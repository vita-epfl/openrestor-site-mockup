import io
import logging
import ssl
from functools import lru_cache
from zipfile import BadZipFile, ZipFile

import botocore.session
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from starlette.responses import StreamingResponse
import soundfile as sf

from .submissions import FRAMES, wav_bytes


PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
LOG = logging.getLogger(__name__)


class S3File(io.RawIOBase):
    """Expose a private object as a seekable file for ZIP member range reads."""

    def __init__(self, client, bucket, key):
        self.client = client
        self.bucket = bucket
        self.key = key
        self.size = client.head_object(Bucket=bucket, Key=key)["ContentLength"]
        self.position = 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=io.SEEK_SET):
        origin = {io.SEEK_SET: 0, io.SEEK_CUR: self.position, io.SEEK_END: self.size}[whence]
        position = origin + offset
        if position < 0:
            raise ValueError("Cannot seek before the start of an object.")
        self.position = position
        return position

    def read(self, size=-1):
        end = self.size if size < 0 else min(self.position + size, self.size)
        if self.position >= end:
            return b""
        result = self.client.get_object(Bucket=self.bucket, Key=self.key,
                                        Range=f"bytes={self.position}-{end - 1}")
        body = result["Body"]
        try:
            content = body.read()
        finally:
            body.close()
        if len(content) != end - self.position:
            raise OSError("Incomplete S3 archive range.")
        self.position = end
        return content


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

    @lru_cache(maxsize=12)
    def archive_audio(self, path, item):
        # Immutable revision paths make this bounded playback cache safe to reuse.
        # Authorization is checked on every request before this method is called.
        try:
            with S3File(self.reader, self.bucket, self.key(path)) as remote:
                with ZipFile(remote) as archive:
                    with sf.SoundFile(io.BytesIO(archive.read(item + ".wav"))) as audio:
                        return wav_bytes(audio.buffer_read(FRAMES, dtype="int16"))
        except (ClientError, BotoCoreError, OSError, ValueError, BadZipFile, RuntimeError) as error:
            LOG.exception("Could not read a study clip from its submitted archive")
            raise HTTPException(503, "Audio is temporarily unavailable. Please retry.") from error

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
