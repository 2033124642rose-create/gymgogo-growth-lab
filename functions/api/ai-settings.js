import {handleAISettings} from '../../server/personal-ai-cookie.mjs'
export const onRequest=({request,env})=>handleAISettings(request,env)
