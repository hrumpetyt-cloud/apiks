import type { Response } from 'express';
import { isProviderAvailable, resolveEffectiveEffort, sanitizePromptInput } from '../src/core/logic';
import type { AIProviderConfig, AgentRoleId, CoreTask, CouncilMessage, ExecutionStageInfo, ExecutionSummary } from '../src/types/apiks';
import { callProviderAdapter } from './adapters';
import { CORE_ROLES } from '../src/core/constants';
import type { OrchestrateRequest } from './orchestrator';
import { platformStore } from './store';

const DEADLINE_MS = 22000;
export async function runFreeOrchestration(req: OrchestrateRequest & {roleOverrides?: unknown}, res: Response, signal: AbortSignal): Promise<void> {
  const started = Date.now();
  const remaining = () => DEADLINE_MS - (Date.now() - started);
  const send = (event: string, data: unknown) => {
    if (!res.writableEnded) res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  };
  const overrides = req.roleOverrides && typeof req.roleOverrides === 'object' && !Array.isArray(req.roleOverrides) ? req.roleOverrides as Record<string,unknown> : {};
  const allowedRoles = new Set(CORE_ROLES.map(r=>r.id));
  const eligible = platformStore.getProviders().map(p=>{
    const assigned = Object.prototype.hasOwnProperty.call(overrides,p.id) ? overrides[p.id] : undefined;
    const roles = Array.isArray(assigned) ? [...new Set(assigned.filter((r): r is AgentRoleId => typeof r==='string' && allowedRoles.has(r as AgentRoleId)))] : p.roles;
    return {...p,roles};
  }).filter(p => isProviderAvailable(p) && p.capabilities.isFreeTier)
    .sort((a,b) => b.capabilities.speedScore - a.capabilities.speedScore);
  const prompt = sanitizePromptInput(req.prompt);
  const requested = resolveEffectiveEffort(prompt, req.effort);
  const effective = req.effort === 'auto' && requested === 'low' && req.mode !== 'max_correctness' && !req.attachments?.length ? 'instant' : requested;
  const council: CouncilMessage[] = [];
  const tasks: CoreTask[] = [];
  const warnings: string[] = [];
  const used = new Set<string>();
  let totalTokens = 0, totalCost = 0, redistributed = 0;
  const stages: ExecutionStageInfo[] = [
    {id:'distributor',label:'CORE: Assigning work',role:'distributor',status:'pending'},
    {id:'workers',label:'Independent answers',role:'worker',status:'pending'},
    {id:'verifier',label:'Cross-checking answers',role:'verifier',status:'pending'},
    {id:'connector',label:'Combining results',role:'connector',status:'pending'}
  ];
  const publish = () => send('stage_update',{stages,effectiveEffort:effective,isDemo:false});
  const state = (p:AIProviderConfig, role:AgentRoleId, animation:string, currentTask:string, progress:number, responseTimeMs=0) =>
    send('agent_state',{providerId:p.id,currentRole:role,animation,currentTask,progress,responseTimeMs,connected:animation!=='losing_connection'});
  const log = (p:AIProviderConfig, role:AgentRoleId, round:number, summary:string) => {
    const message:CouncilMessage={id:'cm-'+council.length+'-'+Date.now(),agentId:p.id,agentName:p.name,protocol:p.protocol,role,round,timestamp:new Date().toISOString(),summary,isDemo:false};
    council.push(message); send('council_message',message);
  };
  const attach = (req.attachments || []).slice(0,10).map(a => a.name+'\n'+(a.textContent || '').slice(0,2000)).join('\n');
  const input = prompt + (attach ? '\nAttached text:\n'+attach : '');
  const instruction = 'Answer accurately and concisely in '+req.responseLanguage+'. Mode: '+req.mode+'. Do not claim to have searched the web or verified facts with tools you did not use. ' +
    (req.mode==='school' ? 'Explain at level '+(req.schoolGrade||'high school')+' with '+(req.schoolStyle||'detailed')+' explanations.' : '');
  async function call(p:AIProviderConfig, role:AgentRoleId, system:string, user:string, maxMs:number) {
    const ms=Math.min(maxMs,remaining()-500);
    if(ms<500 || signal.aborted) throw new Error('Execution time budget exhausted.');
    state(p,role,role==='connector' ? 'connecting_results' : role==='verifier' ? 'checking_info' : req.mode==='coding' ? 'coding' : 'thinking','Working',25);
    send('network_particle',{id:'pt-'+p.id+'-'+role+'-'+Date.now(),fromId:'core',toId:p.id,label:role,kind:'task',timestamp:Date.now()});
    const timeout = new AbortController();
    const combined = AbortSignal.any([signal,timeout.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        callProviderAdapter({provider:p,systemPrompt:system,userPrompt:user,signal:combined}),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>{timeout.abort();reject(new Error('Provider response timed out'));},ms);})
      ]);
      if(!result.text.trim()) throw new Error('Provider returned an empty answer');
      used.add(p.id); totalTokens+=result.tokensUsed;totalCost+=result.estimatedCostUsd;
      platformStore.recordProviderUsage(p.id,result.tokensUsed,result.estimatedCostUsd,result.latencyMs,true);
      state(p,role,'finishing','Completed',100,result.latencyMs);
      send('network_particle',{id:'result-'+p.id+'-'+role+'-'+Date.now(),fromId:p.id,toId:'core',label:role,kind:'result',timestamp:Date.now()});
      return result.text;
    } catch(e) {
      const raw=e instanceof Error?e.message:'Request failed';
      const code=raw.match(/HTTP\s+(\d{3})/i)?.[1];
      const detail=combined.aborted ? 'request timed out or was cancelled' : code ? 'HTTP '+code : 'provider rejected request or returned no answer';
      warnings.push(p.name+': '+detail);
      platformStore.recordProviderUsage(p.id,0,0,0,false);
      state(p,role,'losing_connection',detail,0);
      throw new Error(p.name+': '+detail);
    } finally { if(timer!==undefined) clearTimeout(timer); }
  }
  function finish(answer:string) {
    for(const s of stages) if(s.status==='pending'||s.status==='active') s.status='skipped';
    publish();
    const summary:ExecutionSummary={runId:req.runId,isDemo:false,mode:req.mode,effort:effective,budgetStrategy:'free_only',stages,tasks,totalTokens,estimatedCostUsd:totalCost,actualCostUsd:null,durationMs:Date.now()-started,disagreementsResolved:0,redistributedTasks:redistributed,activeAgentCount:used.size,warnings};
    send('providers_refresh',platformStore.getProviders());
    send('token_chunk',{text:answer});
    send('complete',{finalAnswer:answer,councilLog:council,summary});
    res.end();
  }
  try {
    if(!eligible.length) throw new Error('No eligible free AI provider is configured.');
    stages[0].status='done';stages[0].detail='Time-bounded free hosting pipeline';stages[1].status='active';publish();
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
      const task:CoreTask={taskId:'task-'+(i+1),title:'Independent '+role.replace(/_/g,' ')+' analysis',assignedAgentId:p.id,assignedRole:role,dependencies:[],expectedOutput:'An independent answer and concise evidence',status:'running',budget:{maxTokens:1024,maxCostUsd:0,timeoutMs:11000}};
      tasks.push(task);send('task_update',{tasks});
      try{
        const answer=await call(p,role,instruction+' Your assigned role is '+role+'. '+(CORE_ROLES.find(r=>r.id===role)?.description||'')+' Give an independent answer with relevant evidence.',input,11000);
        task.status='completed';task.result=answer;log(p,role,1,answer.slice(0,1200));return {p,answer};
      }catch(e){task.status='failed';task.error=e instanceof Error?e.message:'Request failed';return null;}
      finally{send('task_update',{tasks});}
    }));
    const good=answers.filter((a):a is NonNullable<typeof a>=>a!==null);
    if(!good.length) throw new Error('No provider returned an answer. '+warnings.join('; '));
    stages[1].status='done';stages[1].detail=good.length+' successful independent answers';publish();
    if(good.length===1){warnings.push('Only one provider answered; no independent cross-check was possible.');finish(good[0].answer);return;}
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
    if(!res.writableEnded){send('providers_refresh',platformStore.getProviders());send('error_event',{message:e instanceof Error?e.message:'Execution failed.',aborted:signal.aborted});res.end();}
  }
}
