import {openAsBlob} from 'node:fs';
import {open} from 'node:fs/promises';
import {BlobSource,Input,ALL_FORMATS,Output,StreamTarget} from './vendor/media.mjs';
import {copyOriginal} from './export.mjs';

export async function copyFileRanges(source,destination,ranges){
  const input=new Input({formats:ALL_FORMATS,source:new BlobSource(await openAsBlob(source))});
  const file=await open(destination,'wx');
  try{
    const result=await copyOriginal(await input.getPrimaryVideoTrack(),await input.getPrimaryAudioTrack(),ranges,Math.max(0,await input.getFirstTimestamp()),()=>{},format=>{
      const target=new StreamTarget(new WritableStream({async write({data,position}){
        let i=0;
        while(i<data.length){
          const {bytesWritten}=await file.write(data,i,data.length-i,position+i);
          if(!bytesWritten)throw Error('File write stopped.');
          i+=bytesWritten;
        }
      }}),{chunked:true});
      return {output:new Output({format,target})};
    });
    return result.ext;
  }finally{await file.close();input.dispose();}
}
