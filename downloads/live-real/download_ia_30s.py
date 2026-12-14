#!/usr/bin/env python3
"""Download declared Internet Archive sources and reconstruct 30-second excerpts."""
import argparse, hashlib, json, pathlib, shutil, subprocess, sys, tempfile, urllib.parse, urllib.request, wave

def digest(path, name):
 h=hashlib.new(name)
 with path.open('rb') as f:
  for data in iter(lambda:f.read(1024*1024),b''): h.update(data)
 return h.hexdigest()

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--manifest',type=pathlib.Path,required=True,help='JSONL manifest with source_id, source_file, source_sha1, start_seconds and clip_id')
 p.add_argument('--output',type=pathlib.Path,required=True)
 args=p.parse_args(); args.output.mkdir(parents=True,exist_ok=True)
 if not shutil.which('ffmpeg'):p.error('ffmpeg is required')
 entries=[json.loads(x) for x in args.manifest.read_text(encoding='utf-8').splitlines() if x.strip()]
 ids=set(); results=[]
 for row in entries:
  clip=row['clip_id']; source=row['source_id']; filename=row['source_file']; sha=row['source_sha1'].lower(); start=float(row['start_seconds'])
  if not clip or clip in ids or '/' in clip or '\\' in clip or clip in ('.','..') or start<0 or len(sha)!=40 or any(x not in '0123456789abcdef' for x in sha):raise ValueError('Invalid clip id, checksum, or timestamp')
  ids.add(clip)
  if row.get('duration_seconds',30)!=30:raise ValueError('Only 30-second excerpts are supported')
  url='https://archive.org/download/'+urllib.parse.quote(source,safe='')+'/'+urllib.parse.quote(filename,safe='')
  cache=args.output/'sources'; cache.mkdir(exist_ok=True); src=cache/(sha+'.source'); dst=args.output/'clips'/f'{clip}.wav'; dst.parent.mkdir(exist_ok=True)
  try:
   if not src.exists() or digest(src,'sha1')!=sha:
    with tempfile.NamedTemporaryFile(dir=cache,delete=False) as t: temp=pathlib.Path(t.name)
    try:
     req=urllib.request.Request(url,headers={'User-Agent':'OpenRestor-dataset-reconstruction/1.0'})
     with urllib.request.urlopen(req,timeout=120) as response, temp.open('wb') as f:shutil.copyfileobj(response,f)
     if digest(temp,'sha1')!=sha:raise ValueError('Source SHA-1 mismatch')
     temp.replace(src)
    finally:temp.unlink(missing_ok=True)
   tmp=dst.with_suffix('.partial.wav')
   try:
    seek=row.get('seek_mode','input')
    if seek not in ('input','output'):raise ValueError('Unsupported seek mode')
    input_args=['-ss',str(start),'-i',str(src)] if seek=='input' else ['-i',str(src),'-ss',str(start)]
    subprocess.run(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y',*input_args,'-t','30','-ar','44100','-ac','2','-c:a','pcm_s16le',str(tmp)],check=True)
    with wave.open(str(tmp),'rb') as w:
     if (w.getnframes(),w.getframerate(),w.getnchannels())!=(1323000,44100,2):raise ValueError('Output is not exactly 30 seconds at 44.1 kHz stereo')
    tmp.replace(dst)
   finally:tmp.unlink(missing_ok=True)
   results.append({'clip_id':clip,'status':'ok','source_url':url,'audio_sha256':digest(dst,'sha256')})
   print('OK',clip,flush=True)
  except Exception as e:
   results.append({'clip_id':clip,'status':'error','source_url':url,'error':str(e)});print('ERROR',clip,str(e),file=sys.stderr,flush=True)
 (args.output/'reconstruction_results.jsonl').write_text(''.join(json.dumps(x,ensure_ascii=False)+'\n' for x in results),encoding='utf-8')
 return int(any(x['status']!='ok' for x in results))
if __name__=='__main__':raise SystemExit(main())
