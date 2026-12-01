import {afterEach,it,expect,vi} from 'vitest'
import {quizRequest} from '../src/party/quizClient'
import {saveChoice} from '../src/ai-settings/choice'
afterEach(()=>{localStorage.clear();vi.unstubAllGlobals()})
const choice={configured:true as const,id:'11111111-1111-4111-a111-111111111111',mode:'cloud' as const,vendor:'deepseek',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-chat'}
it('uses only the own-origin personal endpoint and associates credentials with the saved connection',async()=>{
 saveChoice(choice);const fetcher=vi.fn(async()=>Response.json({partyId:'fixture-party',token:'fixture-token'}));vi.stubGlobal('fetch',fetcher)
 const c:any=await quizRequest('party',{players:1,mode:'solo'})
 expect(fetcher.mock.calls[0][0]).toBe('/api/personal-quiz/party');expect(c.connectionId).toBe(choice.id)
 expect(JSON.stringify(fetcher.mock.calls)).not.toContain('api.deepseek.com')
})
it('does not fall back to the site service if own-key configuration is unavailable',async()=>{
 saveChoice(choice);const fetcher=vi.fn(async()=>Response.json({error:'personal_ai_missing'},{status:409}));vi.stubGlobal('fetch',fetcher)
 await expect(quizRequest('status')).rejects.toThrow('不会改用网站Key')
 expect(fetcher).toHaveBeenCalledOnce();expect(fetcher.mock.calls[0][0]).toBe('/api/personal-quiz/status')
})
it('blocks old party credentials after changing AI configuration before any request',async()=>{
 saveChoice(choice);const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher)
 await expect(quizRequest('question',{}, {partyId:'fixture-party',token:'fixture-token',connectionId:'old-connection'})).rejects.toThrow('AI连接已更改')
 expect(fetcher).not.toHaveBeenCalled()
})
