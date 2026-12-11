#!/usr/bin/env python3
"""Create labelled FMA audio demonstrations from three reviewed excerpts."""
import hashlib,json,subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1];review=Path('/home/alefevre/Desktop/OpenRestor/listening/fma_random40_2026-12-08_v1');selected=[json.loads(s) for s in (review/'selection.jsonl').read_text().splitlines()];rows={x['review_number']:x for x in selected};out=root/'audio';out.mkdir(exist_ok=True);provenance=[]
for number in (2,3,7):
 r=rows[number];source=review/'audio'/f'{number:02d}.wav';assert hashlib.sha256(source.read_bytes()).hexdigest()==r['audio_sha256'];stem=f'fma-{r["source_key"].split(":")[1]}'
 with tempfile.TemporaryDirectory() as temp:
  degraded=Path(temp)/'noisy.wav'
  subprocess.run(['ffmpeg','-v','error','-y','-i',str(source),'-f','lavfi','-i',f'anoisesrc=color=white:amplitude=0.06:sample_rate=44100:seed={number}:duration=30','-filter_complex','[0:a]volume=0.75[m];[1:a]pan=stereo|c0=c0|c1=c0[n];[m][n]amix=inputs=2:duration=first:normalize=0[out]','-map','[out]','-t','30','-c:a','pcm_s16le',str(degraded)],check=True)
  for label,inputpath,filters in [('reference',source,'volume=0.75'),('degraded',degraded,'anull'),('restored',degraded,'afftdn=nr=18:nf=-35')]:
   target=out/f'{stem}-{label}.mp3';subprocess.run(['ffmpeg','-v','error','-y','-i',str(inputpath),'-af',filters,'-t','30','-codec:a','libmp3lame','-b:a','96k',str(target)],check=True)
  provenance.append({'id':stem,'artist':r['artist'],'title':r['title'],'source':r['source_url'],'license':r['license_url'],'source_sha256':r['audio_sha256'],'duration_seconds':30,'modifications':'Excerpt; audio level adjusted; synthetic white noise added; restored with FFmpeg afftdn noise reduction; encoded as MP3.','model':'FFmpeg afftdn noise reduction (DSP baseline; no neural model or checkpoint)','files':{kind:f'audio/{stem}-{kind}.mp3' for kind in ('reference','degraded','restored')}})
(out/'attribution.json').write_text(json.dumps(provenance,indent=2,ensure_ascii=False)+'\n');print('Created',len(provenance),'named examples')
