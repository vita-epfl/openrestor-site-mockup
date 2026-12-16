import logging
import ssl

import botocore.session
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from starlette.responses import StreamingResponse


PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
LOG = logging.getLogger(__name__)


class S3Storage:
    def __init__(self, bucket, endpoint, read_profile, write_profile, prefix):
        self.bucket = bucket
        self.prefix = prefix.strip("/")
        config = Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
            connect_timeout=10,
            read_timeout=90,
        )
        def client(profile):
            session = botocore.session.Session(profile=profile)
            return session.create_client("s3", endpoint_url=endpoint, config=config,
                                         region_name="us-east-1", verify=ssl.get_default_verify_paths().cafile)
        self.reader = client(read_profile)
        self.writer = client(write_profile)

    def key(self, path):
        return f"{self.prefix}/{path}"

    def put(self, path, content, media_type):
        self.writer.put_object(Bucket=self.bucket, Key=self.key(path), Body=content, ContentType=media_type)

    def discard(self, paths):
        for path in paths:
            try:
                self.writer.delete_object(Bucket=self.bucket, Key=self.key(path))
            except (ClientError, BotoCoreError):
                LOG.exception("Could not delete a staged demo object")

    def response(self, path, byte_range, media_type, filename=None):
        headers = {**PRIVATE, "Accept-Ranges": "bytes"}
        if filename:
            headers["Content-Disposition"] = f'attachment; filename="{filename}"'
        try:
            options = {"Range": byte_range} if byte_range else {}
            result = self.reader.get_object(Bucket=self.bucket, Key=self.key(path), **options)
        except ClientError as error:
            status = error.response["ResponseMetadata"]["HTTPStatusCode"]
            if status in (404, 416):
                raise HTTPException(status, "Audio or byte range unavailable.") from error
            LOG.exception("Could not read demo audio from S3")
            raise HTTPException(503, "Storage is temporarily unavailable.") from error
        except BotoCoreError as error:
            LOG.exception("Could not reach S3 for demo playback")
            raise HTTPException(503, "Storage is temporarily unavailable.") from error
        if "ContentRange" in result:
            headers["Content-Range"] = result["ContentRange"]
        headers["Content-Length"] = str(result["ContentLength"])
        body = result["Body"]

        def chunks():
            try:
                yield from body.iter_chunks(256 * 1024)
            finally:
                body.close()

        return StreamingResponse(chunks(), status_code=206 if "ContentRange" in result else 200,
                                 media_type=media_type, headers=headers)
