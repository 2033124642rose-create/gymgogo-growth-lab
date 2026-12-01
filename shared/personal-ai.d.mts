export type AIChoice={configured:true;id:string;mode:'ollama'|'cloud';vendor:string;baseUrl:string;model:string}
export const CLOUD_ENDPOINTS:Record<string,string[]>
export function validatePersonalAI(input:unknown,existing?:unknown):Record<string,string>
export function personalMetadata(config:unknown):AIChoice|{configured:false}
export function personalEnv(config:unknown):Record<string,string>
