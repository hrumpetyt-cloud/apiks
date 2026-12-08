// Strictly bounded text-only workspace actions. Never execute AI-generated code.
export type ProposedFile={name:string;content:string};
const allowed=/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,90}\.(txt|md|json|csv|html|css|js|ts|tsx|py|cpp|h|hpp|ini|xml|yaml|yml|log|glsl|usf)$/iu;
export function isWorkspaceTextName(name:string):boolean{
  return allowed.test(name)&&!name.includes('..')&&!/^(?:env|credentials|secrets|passwords|api[-_ ]?keys)\b/i.test(name)&&!/^\.|[\\/]/.test(name);
}
export function parseWorkspaceAnswer(raw:string,allowCreate:boolean):{answer:string;files:ProposedFile[]}{
  if(!allowCreate)return {answer:raw,files:[]};
  const source=raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try{
    const obj=JSON.parse(source);
    if(!obj||typeof obj.answer!=='string'||!Array.isArray(obj.files))return {answer:raw,files:[]};
    const seen=new Set<string>();
    const files:ProposedFile[]=[];
    for(const f of obj.files.slice(0,5)){
      if(!f||typeof f.name!=='string'||typeof f.content!=='string'||!isWorkspaceTextName(f.name)||f.content.length>100000||seen.has(f.name.toLowerCase()))continue;
      seen.add(f.name.toLowerCase());files.push({name:f.name,content:f.content});
    }
    return {answer:obj.answer,files};
  }catch{return {answer:raw,files:[]};}
}
export function referencedNames(task:string):string[]{
  return [...new Set((task.match(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/gu)||[]).filter(isWorkspaceTextName).map(s=>s.toLowerCase()))];
}
export function wantsCreation(task:string):boolean{
  return /(?:\b(?:create|make|generate|write|save|build|produce|new)\b|созда|сдела|напиш|сохран|izveido|uzrakst|saglab)/iu.test(task)&&/(?:\b(?:file|files|document|script|txt|notepad|html|project|code|folder)\b|файл|документ|скрипт|папк|fail|dokument)/iu.test(task)&&!/\b(?:do not|don't|never)\s+(?:create|save|write)\b/i.test(task);
}
