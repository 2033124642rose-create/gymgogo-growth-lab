export function createQuizEngine(options:unknown):{
 capability():unknown;createParty(players:number,mode?:string):unknown;
 evaluate(operation:unknown,token:string):Promise<unknown>;
 sessionAction(action:string,partyId:string,token:string,input:unknown):unknown;close():void
}
