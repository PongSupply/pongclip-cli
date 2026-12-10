import {playerMasks,playerActivity} from './player-motion.mjs';
import {pointRanges} from './point-phases.mjs';
import {spawn,spawnSync} from 'node:child_process';
import {sampleTimes,thumbnailSize,tabletopCandidate,stableTable} from './table.mjs';
import {fileURLToPath} from 'node:url';
import {AREA,WIDTH,HEIGHT,flightArea,fullCourt,putFrame,RallyTracker,fromCourt,motionThumbnail,changedFraction} from './vision.mjs';

export async function scanVideo(file,video,duration,mode,padding,court,detailed=false){
  let ort;
  try{ort=await import('onnxruntime-node');}catch(e){throw Error('Cannot load the native vision runtime. Use a standard Node.js install and run npm install in the CLI folder. '+e.message);}
  const session=await ort.InferenceSession.create(fileURLToPath(new URL('./models/blurball.onnx',import.meta.url)),{intraOpNumThreads:4});
  const rotated=video.side_data_list?.some(s=>Math.abs(s.rotation)%180===90);
  const w=rotated?video.height:video.width,h=rotated?video.width:video.height;
  let table=null;
  if(!court){
    const thumb=thumbnailSize(w,h);
    const samples=sampleTimes(duration).map(t=>{
      const decoded=spawnSync('ffmpeg',['-v','error','-nostdin','-ss',String(t),'-protocol_whitelist','file','-i',file,'-map','0:v:0','-frames:v','1','-vf','scale='+thumb.width+':'+thumb.height,'-pix_fmt','rgba','-f','rawvideo','pipe:1'],{maxBuffer:2*1024*1024});
      return decoded.status===0&&decoded.stdout.length===thumb.width*thumb.height*4 ? tabletopCandidate(decoded.stdout,thumb.width,thumb.height) : null;
    });
    table=stableTable(samples);
    court=table?flightArea(table,w,h):fullCourt;
    console.log(table?'Tracking the center table.':'Using the full frame.');
  }
  const crop=[court.w*w,court.h*h,court.x*w,court.y*h].map(Math.round).join(':');
  const raw=Buffer.alloc(AREA*3),batch=new Float32Array(9*AREA);
  const transform=fromCourt(court,w,h);

  const masks=playerMasks(table,transform,w/h);
  const motion=[];
  let lastThumb;
  async function scan(start,end,stride,measureMotion=false){
    const tracker=new RallyTracker(mode,transform);
    const filter="fps=25:start_time=0,select='lt(mod(n,"+stride+"),3)',crop="+crop+',scale='+WIDTH+':'+HEIGHT+':force_original_aspect_ratio=decrease,pad='+WIDTH+':'+HEIGHT+':(ow-iw)/2:(oh-ih)/2';
    const child=spawn('ffmpeg',['-v','error','-nostdin','-ss',String(start),'-t',String(end-start),'-protocol_whitelist','file','-i',file,'-map','0:v:0','-an','-vf',filter,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{stdio:['ignore','pipe','inherit']});
    const finished=new Promise(resolve=>{child.once('error',()=>resolve(-1));child.once('close',resolve);});
    let frame=0,used=0;
    try{
      for await(const chunk of child.stdout){
        let pos=0;
        while(pos<chunk.length){
          const length=Math.min(raw.length-used,chunk.length-pos);
          chunk.copy(raw,used,pos,pos+length);used+=length;pos+=length;
          if(used<raw.length)continue;
          used=0;
          const slot=frame%3;
          if(measureMotion && slot===0){
            const thumb=motionThumbnail(raw,3);
            if(lastThumb){
              const change=changedFraction(lastThumb,thumb);
              motion.push({t:start+Math.floor(frame/3)*stride/25,change,players:playerActivity(lastThumb,thumb,masks,change)});
            }
            lastThumb=thumb;
          }
          putFrame(raw,3,batch,slot);
          if(slot===2){
            const {heatmaps}=await session.run({frames:new ort.Tensor('float32',batch,[1,9,HEIGHT,WIDTH])});
            const first=Math.floor(frame/3)*stride;
            tracker.observe(heatmaps.data,[start+first/25,start+(first+1)/25,start+(first+2)/25]);
            heatmaps.dispose();
          }
          frame++;
        }
      }
      if(await finished!==0)throw Error('Video decoding failed.');
      return tracker.points;
    }finally{child.kill();}
  }
  try{
    const points=await scan(0,duration,detailed?3:7,true);
    return pointRanges(points,duration,padding,table,motion,w/h);
  }finally{await session.release();}
}
