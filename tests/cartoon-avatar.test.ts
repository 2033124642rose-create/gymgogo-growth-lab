import {afterEach,expect,it,vi} from 'vitest'
import {captureCartoonAvatar} from '../src/squat-monster/cartoonAvatar'
import {poseFrame} from './squat-fixtures'

afterEach(()=>vi.restoreAllMocks())
function camera(){const v=document.createElement('video');Object.defineProperties(v,{videoWidth:{value:1280},videoHeight:{value:720},readyState:{value:2}});return v}
it('requires a live camera and a fresh visible face before reading pixels',()=>{
  const ctx=vi.spyOn(HTMLCanvasElement.prototype,'getContext')
  expect(captureCartoonAvatar(document.createElement('video'),null).error).toContain('开启摄像头')
  const frame=poseFrame(performance.now())
  frame.landmarks[0].visibility=0;frame.landmarks[2].visibility=0;frame.landmarks[5].visibility=0
  expect(captureCartoonAvatar(camera(),frame).error).toContain('脸部清晰入镜')
  expect(captureCartoonAvatar(camera(),poseFrame(performance.now()-1000)).error).toContain('脸部清晰入镜')
  expect(captureCartoonAvatar(camera(),{...poseFrame(performance.now()),personCount:2}).error).toContain('一个人入镜')
  expect(ctx).not.toHaveBeenCalled()
})
it('crops and mirrors the existing video, posterizes locally, and returns only an in-memory PNG',()=>{
  const pixels={data:new Uint8ClampedArray(256*256*4)}
  for(let i=0;i<pixels.data.length;i+=4)pixels.data.set([111,172,220,255],i)
  const ctx={translate:vi.fn(),scale:vi.fn(),drawImage:vi.fn(),getImageData:vi.fn(()=>pixels),putImageData:vi.fn(),filter:''}
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/png;base64,local-avatar')
  const frame=poseFrame(performance.now()),video=camera()
  const result=captureCartoonAvatar(video,frame)
  expect(result.image).toBe('data:image/png;base64,local-avatar')
  expect(ctx.drawImage.mock.calls[0][0]).toBe(video)
  const [,x,y,size]=ctx.drawImage.mock.calls[0] as unknown as [unknown,number,number,number]
  expect(x).toBeGreaterThanOrEqual(0);expect(y).toBeGreaterThanOrEqual(0)
  expect(x+size).toBeLessThanOrEqual(1280);expect(y+size).toBeLessThanOrEqual(720)
  expect(ctx.scale).toHaveBeenCalledWith(-1,1)
  expect([...pixels.data.slice(0,4)]).toEqual([96,160,224,255])
  expect(ctx.putImageData).toHaveBeenCalledTimes(1)
})
it('reports unsupported canvas and capture failures without uploading anything',()=>{
  const ctx=vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null)
  expect(captureCartoonAvatar(camera(),poseFrame(performance.now())).error).toContain('无法制作头像')
  ctx.mockImplementation(()=>{throw Error('canvas failed')})
  expect(captureCartoonAvatar(camera(),poseFrame(performance.now())).error).toContain('重拍')
})
