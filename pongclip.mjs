#!/usr/bin/env node
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm,readdir,mkdir,stat,writeFile,link} from 'node:fs/promises';
import path from 'node:path';
import {ImpactEnvelope,detect} from './detector.mjs';
const args=process.argv.slice(2);
const vision=args.includes('--vision');
const qualityArg=args.find(a=>a.startsWith('--quality='));
const quality=qualityArg?.slice(10)||'source';
const courtArg=args.find(a=>a.startsWith('--court='));
const [x,y,w,h]=(courtArg?.slice(8)||'0,0,1,1').split(',').map(Number);
const court={x,y,w,h};
if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1.000001||y+h>1.000001){console.error('Court must be x,y,width,height fractions within the frame.');process.exit(2);}
const [source,destination,mode='balanced',beforeArg=vision?'1':'3',afterArg=vision?'.65':'3']=args.filter(a=>a!=='--vision'&&a!=='--detailed'&&a!==courtArg&&a!==qualityArg);
const padding={before:Number(beforeArg),after:Number(afterArg)};
if(!['original','source','1080','720'].includes(quality)||!Object.values(padding).every(n=>Number.isFinite(n)&&n>=0&&n<=30)||!source||!destination||!['balanced','sensitive','strict'].includes(mode)){
  console.log('Usage: node pongclip.mjs <video-or-folder> <output-folder> [balanced|sensitive|strict] [before-seconds] [after-seconds] [--vision] [--detailed] [--court=x,y,width,height] [--quality=original|source|1080|720]');process.exit(source==='--help'?0:2);
}
function tool(exe,args) {
  const p=spawnSync(exe,args,{encoding:'utf8',maxBuffer:5*1024*1024});
  if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr.trim()||exe+' failed');
  return p.stdout;
}
async function audioRanges(file,duration){
  const args=['-v','error','-nostdin','-protocol_whitelist','file','-i',file,'-map','0:a:0','-af','pan=mono|c0=c0,aresample=48000:async=1:first_pts=0','-f','f32le','pipe:1'];
  const p=spawn('ffmpeg',args,{stdio:['ignore','pipe','inherit']});
  const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',resolve);});
  let count=0, tail=Buffer.alloc(0);
  const meter=new ImpactEnvelope(48000,duration);
  try {
    for await(const chunk of p.stdout){
      const bytes=Buffer.concat([tail,chunk]), length=bytes.length-bytes.length%4;
      const data=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+length));
      meter.push(data,count/48000);count+=data.length;tail=bytes.subarray(length);
    }
  } catch (error) {
    p.kill();
    await done.catch(() => {});
    throw error;
  }
  if(await done!==0)throw Error('Audio decoding failed.');
  return detect(meter.levels,duration,mode,padding);
}
async function processMatch(file,outDir){
  const stem=path.basename(file,path.extname(file))+'-'+path.extname(file).slice(1).toLowerCase();
  const base=path.join(outDir,stem+(qualityArg?'-'+quality:'')+'-rallies');
  const output=base+'.mp4';
  if(quality==='original'){
    try{await stat(base+'.webm');console.log('Keeping existing',base+'.webm');return;}catch(e){if(e.code!=='ENOENT')throw e;}
  }
  try{await stat(output);console.log('Keeping existing',output);return;}catch(e){if(e.code!=='ENOENT')throw e;}
  const info=JSON.parse(tool('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,width,height,avg_frame_rate:stream_side_data=rotation','-of','json','-protocol_whitelist','file',file]));
  if(!info.streams.some(s=>s.codec_type==='video')||(!vision&&!info.streams.some(s=>s.codec_type==='audio')))throw Error('A video track is required. For silent videos, use --vision.');
  const duration=Number(info.format.duration);
  if(!Number.isFinite(duration)||duration<=0)throw Error('Invalid media duration.');
  const video=info.streams.find(s=>s.codec_type==='video');
  const ranges=vision?await (await import('./vision-scan.mjs')).scanVideo(file,video,duration,mode,padding,courtArg?court:null,args.includes('--detailed')):await audioRanges(file,duration);
  if(!ranges.length){console.log('No rallies detected:',file);return;}
  const temp=await mkdtemp(path.join(outDir,'.pongclip-'));
  try{
    if(quality==='original'){
      const rendered=path.join(temp,'copied');
      const {copyFileRanges}=await import('./copy-original.mjs');
      const ext=await copyFileRanges(file,rendered,ranges);
      await link(rendered,base+'.'+ext);console.log(base+'.'+ext,JSON.stringify(ranges));return;
    }
    const options=[];
    if(quality==='1080'||quality==='720'){
      const high=quality==='1080',maxLong=high?1920:1280,maxShort=high?1080:720;
      const portrait=video.side_data_list?.some(s=>Math.abs(s.rotation)%180===90)?video.width>video.height:video.height>video.width;
      const [num,den]=video.avg_frame_rate.split('/').map(Number);
      const maxFps=high?60:30;
      const filters=["scale=w='min(iw,"+(portrait?maxShort:maxLong)+")':h='min(ih,"+(portrait?maxLong:maxShort)+")':force_original_aspect_ratio=decrease:force_divisible_by=2"];
      if(num/den>maxFps)filters.push('fps='+maxFps);
      options.push('-vf',filters.join(','),'-pix_fmt','yuv420p','-b:a',high?'192k':'128k');
    }
    const lines=[];
    for(const [i,{start,end}] of ranges.entries()){
      const name='clip-'+i+'.mp4';
      tool('ffmpeg',['-v','error','-nostdin','-ss',String(start),'-protocol_whitelist','file','-i',file,'-t',String(end-start),'-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf',quality==='1080'?'18':quality==='720'?'23':'20','-c:a','aac',...options,path.join(temp,name)]);
      lines.push("file '"+name+"'");
    }
    const list=path.join(temp,'clips.txt'),result=path.join(temp,'result.mp4');
    await writeFile(list,lines.join('\n'));
    tool('ffmpeg',['-v','error','-nostdin','-f','concat','-safe','1','-protocol_whitelist','file','-i',list,'-c','copy','-movflags','+faststart',result]);
    await link(result,output);
    console.log(output,JSON.stringify(ranges));
  }finally{await rm(temp,{recursive:true,force:true});}
}
try{
  for(const exe of ['ffmpeg','ffprobe'])tool(exe,['-version']);
  const dir=path.resolve(destination);await mkdir(dir,{recursive:true});
  const src=path.resolve(source);
  const files=(await stat(src)).isDirectory()?(await readdir(src,{withFileTypes:true})).filter(e=>e.isFile()&&/\.(mp4|mov|webm|mkv|m4v|avi|mts)$/i.test(e.name)&&!/-rallies\.mp4$/i.test(e.name)).map(e=>path.join(src,e.name)).sort():[src];
  if(!files.length)throw Error('No supported videos found in this folder.');
  for(const file of files){try{await processMatch(file,dir);}catch(e){console.error(file,e.message);process.exitCode=1;}}
}catch(e){console.error(e.message);process.exitCode=1;}
