import type {PoseFrame} from '../camera/pose'
export type PhotoResult={image:string;error?:never}|{error:string;image?:never}

// Local camera pixels only; no upload, storage or model request.
export function captureCartoonAvatar(video:HTMLVideoElement,frame:PoseFrame|null):PhotoResult {
  if(!video.videoWidth||!video.videoHeight||video.readyState<2)return {error:'请先开启摄像头，等画面出现后再拍照。'}
  if(!frame||performance.now()-frame.timestamp>800)return {error:'请面向镜头，让脸部清晰入镜后再拍照。'}
  if((frame.personCount??1)>1)return {error:'拍照时请只让你一个人入镜，避免拍到旁人。'}
  const face=[0,2,5,7,8].map(i=>frame.landmarks[i]).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>.02&&p.x<.98&&p.y>.02&&p.y<.98&&(p.visibility??0)>=.5)
  if(face.length<3)return {error:'请面向镜头，让脸部清晰入镜后再拍照。'}
  const xs=face.map(p=>p.x),ys=face.map(p=>p.y),w=video.videoWidth,h=video.videoHeight
  const side=Math.min(w,h,Math.max((Math.max(...xs)-Math.min(...xs))*w*1.8,h*.23))
  const x=Math.max(0,Math.min(w-side,(Math.min(...xs)+Math.max(...xs))*w/2-side/2))
  const y=Math.max(0,Math.min(h-side,(Math.min(...ys)+Math.max(...ys))*h/2-side*.43))
  try {
    const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    if(!ctx)return {error:'当前浏览器无法制作头像，请使用怪兽伙伴。'}
    ctx.translate(256,0);ctx.scale(-1,1)
    ctx.filter='saturate(1.35) contrast(1.1)'
    ctx.drawImage(video,x,y,side,side,0,0,256,256)
    const pixels=ctx.getImageData(0,0,256,256),source=new Uint8ClampedArray(pixels.data)
    for(let i=0;i<source.length;i+=4) {
      const next=i%1024<1020?i+4:i
      const edge=Math.abs(source[i]-source[next])+Math.abs(source[i+1]-source[next+1])+Math.abs(source[i+2]-source[next+2])>140
      for(let c=0;c<3;c++)pixels.data[i+c]=Math.min(255,Math.round(source[i+c]/32)*32)*(edge?.65:1)
    }
    ctx.putImageData(pixels,0,0)
    return {image:canvas.toDataURL('image/png')}
  }catch{return {error:'拍照没有成功，请确认摄像头画面正常后重拍。'}}
}
