import { personalAIDevPlugin } from './server/personal-ai-dev.mjs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createReviewService } from './server/review.mjs'
import { createQuizService } from './server/quiz.mjs'

export default defineConfig(({mode,command})=>{
  const fileEnv=loadEnv(mode,process.cwd(),'')
  const localOwnKey=command==='serve'&&fileEnv.GYMGO_LOCAL_OWN_KEY==='true'
  const env: Record<string,string>={...fileEnv,GYMGO_QUIZ_ENABLED:'false',PUBLIC_AI_ENABLED:'false',
    AI_API_KEY:localOwnKey?fileEnv.AI_API_KEY:'',DASHSCOPE_API_KEY:'',QUIZ_APPROVED_CALLS:'0',QUIZ_BUDGET_CNY:'0'}
  if(localOwnKey&&env.AI_BASE_URL&&!env.AI_ALLOWED_HOSTS){
    try{env.AI_ALLOWED_HOSTS=new URL(env.AI_BASE_URL.trim()).hostname}catch{/* The AI config reports an invalid URL. */}
  }
  const service=createReviewService({env,publicMode:true})

  // Optional local Ollama demo. The browser opts in with ?ai=ollama; the dev server
  // proxies /api/ollama to loopback only, and online Pages Functions never see it.
  const ollamaTarget=fileEnv.OLLAMA_BASE_URL||'http://127.0.0.1:11434'
  const ollamaProxyBase=fileEnv.OLLAMA_PROXY_BASE_URL||'http://127.0.0.1:5174/api/ollama'
  const ollamaProxy:Record<string,{target:string;changeOrigin:boolean;rewrite:(path:string)=>string}>={}
  try{
    const target=new URL(ollamaTarget)
    if(['127.0.0.1','localhost'].includes(target.hostname))ollamaProxy['/api/ollama']={
      target:ollamaTarget,changeOrigin:true,rewrite:(path:string)=>path.replace(/^\/api\/ollama/,''),
    }
  }catch{/* Invalid local target: keep the proxy disabled. */}
  const ollamaEnv:Record<string,string>={
    ...fileEnv,
    AI_PROVIDER:'ollama',
    AI_API_STYLE:'ollama',
    AI_API_KEY:'ollama-local',
    AI_BASE_URL:ollamaProxyBase,
    AI_MODEL:fileEnv.OLLAMA_MODEL||'qwen3.5:9b',
    GYMGO_QUIZ_ENABLED:'true',
    PUBLIC_AI_ENABLED:'false',
  }
  return {...(command==='build'?{define:{'import.meta.env.VITE_AB_ENABLED':JSON.stringify('false')}}:{}),server:{watch:{ignored:['**/.local/**','**/.npm-cache/**']},fs:{deny:['.env*','**/.env*','**/.dev.vars*','**/*.{crt,pem}','**/.git/**','**/.local/**','**/.npm-cache/**','**/server/**']},proxy:ollamaProxy},plugins:[react(),{name:'gymgogo-local-review',configureServer(server){
    const quiz=createQuizService({env,localOwnKey})
    const ollamaQuiz=command==='serve'?createQuizService({env:ollamaEnv,localOwnKey:true,filename:'.local/quiz-state-ollama.json'}):undefined
    server.httpServer?.once('close',()=>{quiz.close();ollamaQuiz?.close()})
    server.middlewares.use((req,res,next)=>{
      if(req.url?.startsWith('/api/quiz/')){
        const provider=req.headers['x-gymgo-ai-provider']
        if(provider!==undefined&&!['ollama','cloud'].includes(String(provider))){res.statusCode=400;res.end(JSON.stringify({error:'invalid_provider'}));return}
        const target=provider==='cloud'?quiz:ollamaQuiz
        if(!target){res.statusCode=503;res.end(JSON.stringify({error:'model_unavailable'}));return}
        void target.handler(req,res);return
      }
      if(req.url?.split('?')[0]==='/api/review'){void service.handler(req,res);return}
      next()
    })
  }},personalAIDevPlugin()]}
})
