import type { Response } from 'express';
import { isProviderAvailable, resolveEffectiveEffort, sanitizePromptInput } from '../src/core/logic';
import type { AIProviderConfig, AgentRoleId, CoreTask, CouncilMessage, ExecutionStageInfo, ExecutionSummary, ProviderRunUsage } from '../src/types/apiks';
import { callProviderAdapter, ProviderHttpError } from './adapters';
import { CORE_ROLES } from '../src/core/constants';
import type { OrchestrateRequest } from './orchestrator';
import { platformStore } from './store';

const DEADLINE_MS = 23000;
const providerCooldowns = new Map<string,number>();
export async function runFreeOrchestration(req: OrchestrateRequest & {roleOverrides?: unknown; reviewDraft?: unknown; priorAgentIds?: unknown; skipProviderIds?: unknown}, res: Response, signal: AbortSignal): Promise<void> {
  const started = Date.now();
  const remaining = () => DEADLINE_MS - (Date.now() - started);
  const send = (event: string, data: unknown) => {
    if (!res.writableEnded) res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  };
  const overrides = req.roleOverrides && typeof req.roleOverrides === 'object' && !Array.isArray(req.roleOverrides) ? req.roleOverrides as Record<string,unknown> : {};
  const allowedRoles = new Set(CORE_ROLES.map(r=>r.id));
  const skipIds = new Set(Array.isArray(req.skipProviderIds) ? req.skipProviderIds.filter(x=>typeof x==='string').slice(0,20) : []);
  const priorIds = new Set(Array.isArray(req.priorAgentIds) ? req.priorAgentIds.filter(x=>typeof x==='string').slice(0,20) : []);
  const reviewDraft = typeof req.reviewDraft==='string' ? req.reviewDraft.slice(0,24000) : '';
  const eligible = platformStore.getProviders().map(p=>{
    const assigned = Object.prototype.hasOwnProperty.call(overrides,p.id) ? overrides[p.id] : undefined;
    const roles = Array.isArray(assigned) ? [...new Set(assigned.filter((r): r is AgentRoleId => typeof r==='string' && allowedRoles.has(r as AgentRoleId)))] : p.roles;
    return {...p,roles};
  }).filter(p => isProviderAvailable(p) && p.capabilities.isFreeTier && !skipIds.has(p.id) && (providerCooldowns.get(p.id) ?? 0)<=Date.now())
    .sort((a,b) => b.capabilities.speedScore - a.capabilities.speedScore);
  const prompt = sanitizePromptInput(req.prompt);
  const requested = resolveEffectiveEffort(prompt, req.effort);
  const effective = req.effort === 'auto' && requested === 'low' && req.mode !== 'max_correctness' && !req.attachments?.length ? 'instant' : requested;
  const council: CouncilMessage[] = [];
  const tasks: CoreTask[] = [];
  const warnings: string[] = [];
  const used = new Set<string>();
  const usage: ProviderRunUsage[] = [];
  let redistributed = 0;
  const stages: ExecutionStageInfo[] = [
    {id:'distributor',label:'CORE: Assigning work',role:'distributor',status:'pending'},
    {id:'workers',label:'Independent answers',role:'worker',status:'pending'},
    {id:'verifier',label:'Cross-checking answers',role:'verifier',status:'pending'},
    {id:'connector',label:'Combining results',role:'connector',status:'pending'}
  ];
  const publish = () => send('stage_update',{stages,effectiveEffort:effective,isDemo:false});
  const state = (p:AIProviderConfig, role:AgentRoleId, animation:string, currentTask:string, progress:number, responseTimeMs=0,retryAt?:number) =>
    send('agent_state',{providerId:p.id,currentRole:role,animation,currentTask,progress,responseTimeMs,retryAt,connected:animation!=='losing_connection'});
  const log = (p:AIProviderConfig, role:AgentRoleId, round:number, summary:string) => {
    const message:CouncilMessage={id:'cm-'+council.length+'-'+Date.now(),agentId:p.id,agentName:p.name,protocol:p.protocol,role,round,timestamp:new Date().toISOString(),summary,isDemo:false};
    council.push(message); send('council_message',message);
  };
  const attach = (req.attachments || []).slice(0,10).map(a => a.name+'\n'+(a.textContent || '').slice(0,2000)).join('\n');
  const input = prompt + (attach ? '\nAttached text:\n'+attach : '');
  const instruction = (effective==='maximum' ? 'Answer thoroughly and accurately in ' : 'Answer accurately and concisely in ')+req.responseLanguage+'. Mode: '+req.mode+'. Do not claim to have searched the web or verified facts with tools you did not use. ' +
    (req.mode==='school' ? 'Explain at level '+(req.schoolGrade||'high school')+' with '+(req.schoolStyle||'detailed')+' explanations.' : '');
  const tokenCap = effective==='maximum' ? 4096 : effective==='high' ? 3072 : effective==='medium' ? 2048 : effective==='instant' ? 512 : 1024;
  const reasoning = effective==='maximum' || effective==='high' ? 'high' : effective==='medium' ? 'medium' : 'low';
  async function call(p:AIProviderConfig, role:AgentRoleId, system:string, user:string, maxMs:number) {
    const stopAt=Date.now()+Math.min(maxMs,remaining()-800);
    let lastDetail='Request failed';
    for(let attempt=0;attempt<2;attempt++){
      const left=Math.min(stopAt-Date.now(),remaining()-800);
      if(left<1000 || signal.aborted) break;
      const ms=attempt===0 && left>7000 ? Math.floor(left*(effective==='maximum'?0.82:0.72)) : left;
      const begin=Date.now();
      const cooldown=providerCooldowns.get(p.id) ?? 0;
      if(cooldown>begin) throw new Error(p.name+': cooldown active');
      state(p,role,attempt>0?'recovering':role==='connector'?'connecting_results':role==='verifier'?'checking_info':req.mode==='coding'?'coding':'thinking',attempt>0?'Retrying request':'Working',25);
      send('network_particle',{id:'pt-'+p.id+'-'+role+'-'+Date.now(),fromId:'core',toId:p.id,label:role,kind:'task',timestamp:Date.now()});
      const timeout=new AbortController();
      const combined=AbortSignal.any([signal,timeout.signal]);
      const timer=setTimeout(()=>timeout.abort(),ms);
      let recorded=false;
      try{
        const result=await callProviderAdapter({provider:p,systemPrompt:system,userPrompt:user,signal:combined,maxOutputTokens:tokenCap,reasoningEffort:reasoning});
        const ok=!!result.text.trim();
        const entry:ProviderRunUsage={providerId:p.id,providerName:p.name,model:result.modelUsed||p.modelId,status:ok?'success':'error',tokens:result.tokensUsed,tokenSource:result.tokensReported?'reported':'estimated',estimatedCostUsd:result.estimatedCostUsd,actualCostUsd:result.actualCostUsd??null,latencyMs:result.latencyMs};
        if(result.inputTokens!==undefined) entry.inputTokens=result.inputTokens;
        if(result.outputTokens!==undefined) entry.outputTokens=result.outputTokens;
        if(!ok) entry.error='Empty answer';
        usage.push(entry);
        platformStore.recordProviderUsage(p.id,result.tokensUsed,result.estimatedCostUsd,result.latencyMs,ok);
        recorded=true;
        if(!ok) throw new Error('Empty answer');
        used.add(p.id);
        providerCooldowns.delete(p.id);
        state(p,role,'finishing','Completed',100,result.latencyMs);
        send('network_particle',{id:'result-'+p.id+'-'+role+'-'+Date.now(),fromId:p.id,toId:'core',label:role,kind:'result',timestamp:Date.now()});
        return result.text;
      }catch(e){
        const status=e instanceof ProviderHttpError?e.status:undefined;
        const timedOut=timeout.signal.aborted;
        lastDetail=signal.aborted?'Cancelled':timedOut?'Request timed out':status?'HTTP '+status:'Network or empty-response error';
        if(!recorded){
          usage.push({providerId:p.id,providerName:p.name,model:p.modelId,status:'error',tokens:null,tokenSource:'unknown',estimatedCostUsd:null,actualCostUsd:null,latencyMs:Date.now()-begin,error:lastDetail});
          platformStore.recordProviderUsage(p.id,0,0,Date.now()-begin,false);
        }
        const transient=!signal.aborted && (timedOut || status===408 || status===429 || (status!==undefined && status>=500) || status===undefined);
        const retryDelay=status===429?(e instanceof ProviderHttpError?e.retryAfterMs??60000:60000):e instanceof ProviderHttpError?e.retryAfterMs??700:700;
        const canRetry=transient&&attempt===0&&Math.min(stopAt-Date.now(),remaining()-800)>retryDelay+1500;
        const retryAt=transient?Date.now()+(canRetry?retryDelay:Math.max(retryDelay,5000)):undefined;
        if(retryAt!==undefined) providerCooldowns.set(p.id,retryAt);
        if(canRetry){
          state(p,role,'recovering',lastDetail+'; retrying',0,0,retryAt);
          redistributed++;
          await new Promise(resolve=>setTimeout(resolve,retryDelay+25));
          continue;
        }
        state(p,role,'losing_connection',lastDetail,0,Date.now()-begin,retryAt);
        break;
      }finally{clearTimeout(timer);}
    }
    warnings.push(p.name+': '+lastDetail);
    throw new Error(p.name+': '+lastDetail);
  }
  function makeSummary():ExecutionSummary {
    for(const s of stages) if(s.status==='pending'||s.status==='active') s.status='skipped';
    const reportedTokens=usage.reduce((n,u)=>n+(u.tokenSource==='reported'?(u.tokens??0):0),0);
    const estimatedTokens=usage.reduce((n,u)=>n+(u.tokenSource==='estimated'?(u.tokens??0):0),0);
    const actualCostUsd=usage.length>0&&usage.every(u=>u.actualCostUsd!==null)?usage.reduce((n,u)=>n+(u.actualCostUsd??0),0):null;
    return {runId:req.runId,isDemo:false,mode:req.mode,effort:effective,budgetStrategy:'free_only',stages,tasks,totalTokens:reportedTokens+estimatedTokens,reportedTokens,estimatedTokens,usage,successfulProviderIds:[...used],estimatedCostUsd:usage.reduce((n,u)=>n+(u.estimatedCostUsd??0),0),actualCostUsd,durationMs:Date.now()-started,disagreementsResolved:0,redistributedTasks:redistributed,activeAgentCount:used.size,warnings};
  }
  function finish(answer:string) {
    const summary=makeSummary();
    publish();
    send('providers_refresh',platformStore.getProviders().map(p=>({...p,secretRef:p.secretRef.startsWith('env:')?p.secretRef:'vault:••••'})));
    send('token_chunk',{text:answer});
    send('complete',{finalAnswer:answer,councilLog:council,summary});
    res.end();
  }
  try {
    if(!eligible.length) throw new Error('No eligible free AI provider is configured.');
    stages[0].status='done';stages[0].detail='Time-bounded free hosting pipeline';stages[1].status='active';publish();
    if(reviewDraft){
      stages[1].status='skipped';
      stages[2].status='active';stages[2].label='Maximum: final independent review';publish();
      const ranked=eligible.slice().sort((a,b)=>Number(priorIds.has(a.id))-Number(priorIds.has(b.id)) || Number(b.roles.includes('verifier'))-Number(a.roles.includes('verifier')) || b.capabilities.speedScore-a.capabilities.speedScore);
      const independent=ranked.find(p=>!priorIds.has(p.id));
      const known=ranked.find(p=>priorIds.has(p.id));
      const reviewers=[...new Map([independent,known,...ranked].filter((p):p is AIProviderConfig=>!!p).map(p=>[p.id,p])).values()].slice(0,2);
      const revisions=await Promise.all(reviewers.map(async p=>{
        try{
          const answer=await call(p,'verifier',instruction+' Review the draft against the original request. Correct mistakes, improve completeness, preserve working code and return the full revised answer, not merely review notes.',input+'\n\nDraft to review:\n'+reviewDraft,Math.min(19000,remaining()-800));
          log(p,'verifier',4,'Reviewed and revised the draft: '+answer.slice(0,1000));
          return {p,answer};
        }catch{redistributed++;return null;}
      }));
      const result=revisions.find(r=>r&&!priorIds.has(r.p.id))||revisions.find(r=>r!==null);
      if(result){
        stages[2].status='done';stages[2].agentName=result.p.name;stages[2].detail=priorIds.has(result.p.id)?'Additional self-review':'Review by an additional provider';
        stages[3].status='done';stages[3].label='Maximum: revised answer';
        finish(result.answer);return;
      }
      throw new Error('Additional review failed. '+warnings.join('; '));
    }
    if(effective==='instant') {
      for(const p of eligible) {
        try {
          const answer=await call(p,'worker',instruction,input,9500);
          stages[1].status='done';stages[1].agentName=p.name;finish(answer);return;
        }catch {redistributed++;if(remaining()<1000||signal.aborted)break;}
      }
      throw new Error('All attempted providers failed. '+warnings.join('; '));
    }
    const workers=eligible.slice().sort((a,b)=>Number(b.roles.includes('worker'))-Number(a.roles.includes('worker')) || b.capabilities.speedScore-a.capabilities.speedScore).slice(0,effective==='low'?2:3);
    const reservedRoles:AgentRoleId[]=['supervisor','distributor','planner','connector','editor','verifier','judge','backup_agent'];
    const getWorkerRole=(p:AIProviderConfig):AgentRoleId=>p.roles.find(r=>!reservedRoles.includes(r)) || p.roles[0] || 'worker';
    const answers=await Promise.all(workers.map(async(p,i)=>{
      const role=getWorkerRole(p);
      const task:CoreTask={taskId:'task-'+(i+1),title:'Independent '+role.replace(/_/g,' ')+' analysis',assignedAgentId:p.id,assignedRole:role,dependencies:[],expectedOutput:'An independent answer and concise evidence',status:'running',budget:{maxTokens:tokenCap,maxCostUsd:0,timeoutMs:effective==='maximum'?17000:11000}};
      tasks.push(task);send('task_update',{tasks});
      try{
        const answer=await call(p,role,instruction+' Your assigned role is '+role+'. '+(CORE_ROLES.find(r=>r.id===role)?.description||'')+' Give an independent answer with relevant evidence.',input,effective==='maximum'?17000:11000);
        task.status='completed';task.result=answer;log(p,role,1,answer.slice(0,1200));return {p,answer};
      }catch(e){task.status='failed';task.error=e instanceof Error?e.message:'Request failed';return null;}
      finally{send('task_update',{tasks});}
    }));
    const good=answers.filter((a):a is NonNullable<typeof a>=>a!==null);
    if(!good.length) throw new Error('No provider returned an answer. '+warnings.join('; '));
    stages[1].status='done';stages[1].detail=good.length+' successful independent answers';publish();
    if(good.length===1){warnings.push('First pass: only one provider answered; no independent cross-check in this pass.');finish(good[0].answer);return;}
    const findings=good.map(a=>a.p.name+':\n'+a.answer).join('\n\n');
    let review='';
    if((effective==='high'||effective==='maximum'||req.mode==='max_correctness')&&remaining()>10000) {
      stages[2].status='active';publish();
      const p=eligible.find(p=>p.roles.includes('verifier')) || good[1].p;
      try{review=await call(p,'verifier',instruction+' Compare the independent answers. Identify specific disagreements and errors without assuming the majority is right.',input+'\n\n'+findings,4500);log(p,'verifier',2,review.slice(0,1200));stages[2].status='done';}
      catch{stages[2].status='error';warnings.push('Cross-check did not finish.');}
    }else stages[2].status='skipped';
    stages[3].status='active';publish();
    for(const a of good.slice().sort((a,b)=>Number(b.p.roles.includes('connector'))-Number(a.p.roles.includes('connector')))) {
      if(remaining()<1200||signal.aborted)break;
      try{
        const final=await call(a.p,'connector',instruction+' Synthesize the independent answers into a single answer. Resolve differences using evidence and state uncertainty when necessary. Do not invent verification.',input+'\n\nIndependent answers:\n'+findings+'\n\nReview:\n'+review,7000);
        log(a.p,'connector',3,final.slice(0,1200));stages[3].status='done';stages[3].agentName=a.p.name;finish(final);return;
      }catch{redistributed++;}
    }
    stages[3].status='error';
    warnings.push('Synthesis did not finish within the hosting deadline; independent results are shown without a final consensus.');
    finish('**Independent answers (final synthesis unavailable)**\n\n'+findings);
  }catch(e){
    if(!res.writableEnded){for(const s of stages)if(s.status==='active')s.status='error';const summary=makeSummary();publish();send('providers_refresh',platformStore.getProviders().map(p=>({...p,secretRef:p.secretRef.startsWith('env:')?p.secretRef:'vault:••••'})));send('error_event',{message:e instanceof Error?e.message:'Execution failed.',aborted:signal.aborted,summary});res.end();}
  }
}
