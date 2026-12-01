/* Classic worker: MediaPipe's IIFE/WASM loader uses importScripts. Never sends frames over the network. */
let landmarker
let detectorBackend = 'CPU'
let initializing = false
let stage = 'script'
let duoActive = false
let multipleAllowed = false
let cropCanvas
const progress = value => { stage=value; self.postMessage({type:'progress',stage}) }

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    if (initializing || landmarker) return
    initializing = true
    try {
      progress('script')
      importScripts('/mediapipe/vision_bundle.js')
      progress('wasm')
      const fileset = await Vision.FilesetResolver.forVisionTasks('/mediapipe/wasm')
      progress('model')
      const options = {
        baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'GPU' },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: 'VIDEO', numPoses: data.detectMultiple ? 3 : 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5, outputSegmentationMasks: false,
      }
      multipleAllowed=!!data.detectMultiple
      try {
        landmarker = await Vision.PoseLandmarker.createFromOptions(fileset, options)
        detectorBackend = 'GPU'
      } catch {
        progress('cpu')
        // A separate canvas avoids reusing a failed GPU context.
        landmarker = await Vision.PoseLandmarker.createFromOptions(fileset, {
          ...options, canvas: new OffscreenCanvas(1, 1),
          baseOptions: { ...options.baseOptions, delegate: 'CPU' },
        })
      }
      self.postMessage({ type: 'ready', backend: detectorBackend })
    } catch {
      landmarker?.close()
      landmarker = undefined
      self.postMessage({ type: 'error', code: 'model', stage })
    } finally {
      initializing = false
    }
  } else if (data.type === 'frame') {
    const frame = data.frame
    try {
      if (!landmarker) throw new Error('Detector not initialized')
      const start = performance.now()
      const duoMode=!!data.duoMode
      if(duoMode!==duoActive) {
        // A single model processes the two regions sequentially. IMAGE mode
        // prevents a VIDEO tracking ROI from jumping between the two players.
        await landmarker.setOptions({runningMode:duoMode?'IMAGE':'VIDEO',numPoses:duoMode?1:multipleAllowed?3:1,minPoseDetectionConfidence:duoMode?.3:.5,
          minPosePresenceConfidence:duoMode?.3:.5,minTrackingConfidence:duoMode?.3:.5})
        duoActive=duoMode
      }
      let candidates
      if(duoMode) {
        candidates=[]
        cropCanvas??=new OffscreenCanvas(1,1)
        // A small overlap preserves shoulders near the center divider.
        const width=Math.round(frame.width*.56)
        if(cropCanvas.width!==width)cropCanvas.width=width
        if(cropCanvas.height!==frame.height)cropCanvas.height=frame.height
        const context=cropCanvas.getContext('2d')
        if(!context)throw Error('No crop context')
        for(const side of [0,1]) {
          const x=side===0?0:frame.width-width
          context.drawImage(frame,x,0,width,frame.height,0,0,width,frame.height)
          const result=landmarker.detect(cropCanvas)
          // Copy before the next call; coordinates are returned in full-frame
          // space so existing drawing, photos, tracking and controls agree.
          const landmarks=result.landmarks[0]?.map(p=>({...p,x:(x+p.x*width)/frame.width,...(Number.isFinite(p.z)?{z:p.z*width/frame.width}:{})}))
          if(landmarks?.[11]&&landmarks[12]) {
            const center=(landmarks[11].x+landmarks[12].x)/2
            // Never output the same center-line person from both crops.
            if(side===0?center<.5:center>.5)candidates.push({landmarks,worldLandmarks:(result.worldLandmarks[0]??[]).map(p=>({...p}))})
          }
          result.close?.()
        }
      } else {
        const result=landmarker.detectForVideo(frame,data.timestamp)
        candidates=result.landmarks.map((landmarks,index)=>({landmarks,worldLandmarks:result.worldLandmarks[index]??[]}))
      }
      self.postMessage({
        type: 'result',duoMode,strategy:duoMode?'split-image':'full-video', candidates, personCount:candidates.length,landmarks:candidates[0]?.landmarks??[],worldLandmarks:candidates[0]?.worldLandmarks??[],timestamp: data.timestamp,
        inferenceMs: performance.now() - start,
      })
    } catch {
      self.postMessage({ type: 'error', code: 'inference' })
    } finally {
      frame.close()
    }
  }
}
