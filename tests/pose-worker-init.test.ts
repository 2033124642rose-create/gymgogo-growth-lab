// @vitest-environment node
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {it,expect,vi} from 'vitest'
const source=readFileSync(new URL('../public/pose-worker.js',import.meta.url),'utf8')
function setup(create:ReturnType<typeof vi.fn>){
 const messages:any[]=[];const self:any={postMessage:(m:any)=>messages.push(m)}
 const draw=vi.fn()
 vm.runInNewContext(source,{self,importScripts:vi.fn(),OffscreenCanvas:class{constructor(public width:number,public height:number){}getContext(){return {drawImage:draw}}},Vision:{FilesetResolver:{forVisionTasks:async()=>({})},PoseLandmarker:{createFromOptions:create}},performance:{now:()=>1}})
 return {self,messages,draw}
}
it('does not duplicate pending or completed initialization',async()=>{
 let resolve!:(v:any)=>void;const create=vi.fn(()=>new Promise(r=>resolve=r));const {self,messages}=setup(create)
 const first=self.onmessage({data:{type:'init'}});await Promise.resolve();await self.onmessage({data:{type:'init'}});expect(create).toHaveBeenCalledTimes(1)
 resolve({close:vi.fn()});await first;await self.onmessage({data:{type:'init'}});expect(create).toHaveBeenCalledTimes(1);expect(messages.some(m=>m.type==='ready')).toBe(true)
})
it('reports CPU fallback progress without changing detector thresholds',async()=>{
 const create=vi.fn().mockRejectedValueOnce(Error('GPU unavailable')).mockResolvedValueOnce({close:vi.fn()});const {self,messages}=setup(create);await self.onmessage({data:{type:'init'}})
 expect(create).toHaveBeenCalledTimes(2);expect(create.mock.calls[1][1]).toMatchObject({baseOptions:{delegate:'CPU'},minPoseDetectionConfidence:0.5,minTrackingConfidence:0.5});expect(messages.some(m=>m.stage==='cpu')).toBe(true)
})
it('reports model stage failure and permits only manual re-init',async()=>{
 const create=vi.fn().mockRejectedValue(Error('fixture failure'));const {self,messages}=setup(create);await self.onmessage({data:{type:'init'}});expect(create).toHaveBeenCalledTimes(2);expect(messages.at(-1)).toMatchObject({type:'error',code:'model',stage:'cpu'})
})
it('uses two sequential IMAGE crops in duo mode and restores the existing VIDEO mode for solo',async()=>{
 const detector={setOptions:vi.fn().mockResolvedValue(undefined),detect:vi.fn(()=>({landmarks:[],worldLandmarks:[]})),detectForVideo:vi.fn(()=>({landmarks:[],worldLandmarks:[]}))}
 const create=vi.fn().mockResolvedValue(detector),{self,messages}=setup(create)
 await self.onmessage({data:{type:'init',detectMultiple:true}})
 const close=vi.fn()
 for(const [timestamp,duoMode] of [[100,true],[200,true],[300,false]])await self.onmessage({data:{type:'frame',frame:{width:640,height:480,close},timestamp,duoMode}})
 expect(create).toHaveBeenCalledTimes(1)
 expect(detector.setOptions.mock.calls).toEqual([[{runningMode:'IMAGE',numPoses:1,minPoseDetectionConfidence:.3,minPosePresenceConfidence:.3,minTrackingConfidence:.3}],[{runningMode:'VIDEO',numPoses:3,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5}]])
 expect(detector.detect).toHaveBeenCalledTimes(4)
 expect(detector.detectForVideo).toHaveBeenCalledTimes(1)
 expect(close).toHaveBeenCalledTimes(3)
 expect(messages.filter(m=>m.type==='result').map(m=>m.duoMode)).toEqual([true,true,false])
})
it('finds one person per half even when the full-frame detector only returns one and remaps coordinates',async()=>{
 const point=(x:number)=>Array.from({length:33},()=>({x,y:.3,z:0,visibility:.8}))
 const result=()=>({landmarks:[point(.5)],worldLandmarks:[[{x:1,y:2,z:3}]],close:vi.fn()})
 const detector={setOptions:vi.fn().mockResolvedValue(undefined),detect:vi.fn(result),detectForVideo:vi.fn(result)}
 const create=vi.fn().mockResolvedValue(detector),{self,messages,draw}=setup(create)
 await self.onmessage({data:{type:'init',detectMultiple:true}})
 const frame={width:640,height:480,close:vi.fn()}
 await self.onmessage({data:{type:'frame',frame,timestamp:100,duoMode:false}})
 expect(messages.at(-1).personCount).toBe(1)
 await self.onmessage({data:{type:'frame',frame,timestamp:200,duoMode:true}})
 const last=messages.at(-1)
 expect(last.personCount).toBe(2)
 expect(last.candidates[0].landmarks[11].x).toBeCloseTo(179/640)
 expect(last.candidates[1].landmarks[11].x).toBeCloseTo(461/640)
 expect(last.candidates[0].landmarks[11].y).toBe(.3)
 expect(last.candidates[1].worldLandmarks[0]).toEqual({x:1,y:2,z:3})
 expect(draw.mock.calls.map(c=>c.slice(1,5))).toEqual([[0,0,358,480],[282,0,358,480]])
 expect(create).toHaveBeenCalledTimes(1)
})
it('does not emit a crop detection belonging to the opposite half or retain a missing side',async()=>{
 const points=(x:number)=>Array.from({length:33},()=>({x,y:.3,visibility:.8}))
 const detector={setOptions:vi.fn().mockResolvedValue(undefined),detect:vi.fn().mockReturnValueOnce({landmarks:[points(.99)],worldLandmarks:[]}).mockReturnValueOnce({landmarks:[],worldLandmarks:[]})}
 const {self,messages}=setup(vi.fn().mockResolvedValue(detector))
 await self.onmessage({data:{type:'init'}})
 await self.onmessage({data:{type:'frame',frame:{width:640,height:480,close:vi.fn()},timestamp:100,duoMode:true}})
 expect(messages.at(-1)).toMatchObject({type:'result',personCount:0,candidates:[]})
})
