import React,{useEffect,useRef,useState} from 'react';
import {Monitor,Folder,FileText,Code2,Globe,Box,HardDrive,Settings,Plus,Download,Upload,Play,Square,Save,Trash2,ArrowLeft,Maximize2,Minimize2,RefreshCw,Search,ExternalLink} from 'lucide-react';
import type {AIProviderConfig} from '../types/apiks';
import {RobotAvatar} from './RobotAvatar';
import {apiFetch} from '../firebase/api';
import {isWorkspaceTextName,referencedNames,wantsCreation,type ProposedFile} from '../core/workspaceActions';
import {prepareDrive,authorizeDrive,disconnectDrive,listBackups,saveBackup,readBackup,chooseDriveFiles,importDriveText,uploadWorkspaceFile,type BackupInfo} from '../firebase/workspaceDrive';

type Tool='files'|'notepad'|'browser'|'code'|'blender'|'unreal'|'settings'|'drive';
type FileItem={id:string;folder:string;name:string;content:string;updated:string};
type Entry={id:string;agent:string;tool:string;task:string;model:string;tokens:number;tokenSource:string;estimatedCostUsd:number;actualCostUsd:number|null;at:string};
type Workspace={version:1;files:FileItem[];profiles:Record<string,string>;history:Entry[];displayName:string;accent:string};
type SearchItem={title:string;pageid:number;snippet:string};
type Answer={answer:string;providerId:string;model:string;tokens:number;tokenSource:string;estimatedCostUsd:number;actualCostUsd:number|null;latencyMs:number;files?:ProposedFile[]};
type AgentResult={name:string;id:string;result?:Answer;error?:string};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,10);
const stamp=()=>new Date().toISOString();
const folders=['shared','gemini','groq','openrouter','chatgpt','claude','deepseek','mistral','grok'];
const empty=():Workspace=>({version:1,files:[],profiles:{},history:[],displayName:'APIK Computer',accent:'#FFD600'});
const text=(x:unknown,max:number)=>typeof x==='string'?x.slice(0,max):'';
const fileName=(x:string)=>x.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,100)||'untitled.txt';
const fileLimit=100000;
const workspaceLimit=1500000;
function normalize(input:unknown):Workspace{
  if(!input||typeof input!=='object')throw Error('Invalid workspace.');
  const w=input as Partial<Workspace>;
  if(w.version!==1||!Array.isArray(w.files)||!w.profiles||typeof w.profiles!=='object')throw Error('Not an APIK workspace backup.');
  const ids=new Set<string>();
  const files=w.files.slice(0,200).flatMap(f=>{
    if(!f||typeof f.content!=='string')return [];
    const id=text(f.id,80)||uid();if(ids.has(id))return [];ids.add(id);
    return [{id,folder:folders.includes(f.folder)?f.folder:'shared',name:fileName(text(f.name,100)),content:f.content.slice(0,fileLimit),updated:text(f.updated,40)||stamp()}];
  });
  const profiles:Record<string,string>={};
  for(const id of folders)profiles[id]=text(w.profiles[id],3000);
  const history=Array.isArray(w.history)?w.history.slice(0,100).filter(x=>x&&typeof x.agent==='string'&&typeof x.task==='string').map(x=>({id:text(x.id,80)||uid(),agent:text(x.agent,40),tool:text(x.tool,40),task:text(x.task,200),model:text(x.model,100),tokens:typeof x.tokens==='number'&&Number.isFinite(x.tokens)?Math.max(0,x.tokens):0,tokenSource:text(x.tokenSource,20),estimatedCostUsd:typeof x.estimatedCostUsd==='number'&&Number.isFinite(x.estimatedCostUsd)?Math.max(0,x.estimatedCostUsd):0,actualCostUsd:typeof x.actualCostUsd==='number'&&Number.isFinite(x.actualCostUsd)?Math.max(0,x.actualCostUsd):null,at:text(x.at,40)})):[];
  const result:Workspace={version:1,files,profiles,history,displayName:text(w.displayName,40)||'APIK Computer',accent:/^#[0-9a-f]{6}$/i.test(w.accent||'')?w.accent!:'#FFD600'};
  if(JSON.stringify(result).length>workspaceLimit)throw Error('Workspace exceeds the 1.5 MB local text limit.');
  return result;
}
function download(name:string,data:string,type='text/plain'){
  const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const button='inline-flex items-center gap-2 rounded-lg border border-neutral-700 bg-[#171717] px-3 py-2 text-xs text-neutral-200 hover:border-[#FFD600] disabled:opacity-40 disabled:cursor-not-allowed';
const primary='inline-flex items-center gap-2 rounded-lg bg-[#FFD600] px-3 py-2 text-xs font-bold text-black hover:bg-[#FFF59D] disabled:opacity-40';
const field='w-full rounded-lg border border-neutral-700 bg-[#0A0A0A] px-3 py-2 text-sm text-white outline-none focus:border-[#FFD600]';
const apps:{id:Tool;name:string;Icon:typeof Monitor;subtitle:string}[]=[
  {id:'files',name:'AI folders',Icon:Folder,subtitle:'File manager'},
  {id:'notepad',name:'Notepad',Icon:FileText,subtitle:'Text editor'},
  {id:'browser',name:'Browser',Icon:Globe,subtitle:'Public research'},
  {id:'code',name:'Code Studio',Icon:Code2,subtitle:'Edit and export code'},
  {id:'blender',name:'Blender',Icon:Box,subtitle:'3D plans and scripts'},
  {id:'unreal',name:'Unreal Engine',Icon:Box,subtitle:'Game project plans'},
  {id:'drive',name:'Google Drive',Icon:HardDrive,subtitle:'Private backups'},
  {id:'settings',name:'Personalization',Icon:Settings,subtitle:'Agent instructions'}
];
export const AIComputer:React.FC<{userId:string;providers:AIProviderConfig[];language:string}>=({userId,providers,language})=>{
  const storageKey='apiks.computer.v1.'+userId;
  const [workspace,setWorkspace]=useState<Workspace>(()=>{try{const raw=localStorage.getItem(storageKey);return raw?normalize(JSON.parse(raw)):empty();}catch{return empty();}});
  const [tool,setTool]=useState<Tool>('files');
  const [folder,setFolder]=useState('shared');
  const [active,setActive]=useState<string|null>(null);
  const [name,setName]=useState('notes.txt');
  const [draft,setDraft]=useState('');
  const [status,setStatus]=useState('');
  const [full,setFull]=useState(false);
  const [agent,setAgent]=useState('groq');
  const [together,setTogether]=useState(false);
  const [autoCreate,setAutoCreate]=useState(true);
  const [agentResults,setAgentResults]=useState<AgentResult[]>([]);
  const [createdFiles,setCreatedFiles]=useState<string[]>([]);
  const [activity,setActivity]=useState<string[]>([]);
  const workspaceRef=useRef(workspace);
  workspaceRef.current=workspace;
  const logAction=(line:string)=>setActivity(prev=>[new Date().toLocaleTimeString()+' · '+line,...prev].slice(0,25));
  const [task,setTask]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const [answer,setAnswer]=useState<Answer|null>(null);
  const [busy,setBusy]=useState(false);
  const [phase,setPhase]=useState('');
  const [query,setQuery]=useState('');
  const [searchResults,setSearchResults]=useState<SearchItem[]>([]);
  const [research,setResearch]=useState<SearchItem[]>([]);
  const [searching,setSearching]=useState(false);
  const [clientId,setClientId]=useState(()=>{try{return localStorage.getItem(storageKey+'.oauthClient')||'';}catch{return '';}});
  const [pickerKey,setPickerKey]=useState(()=>{try{return localStorage.getItem(storageKey+'.pickerKey')||'';}catch{return '';}});
  const [projectNumber,setProjectNumber]=useState(()=>{try{return localStorage.getItem(storageKey+'.projectNumber')||'';}catch{return '';}});
  const [gisReady,setGisReady]=useState(false);
  const [driveToken,setDriveToken]=useState<{token:string;expiresAt:number}|null>(null);
  const [backups,setBackups]=useState<BackupInfo[]>([]);
  const [driveBusy,setDriveBusy]=useState(false);
  const importRef=useRef<HTMLInputElement>(null);
  const restoreRef=useRef<HTMLInputElement>(null);
  const abortRef=useRef<AbortController|null>(null);
  const ready=providers.filter(p=>p.hasSecret&&p.status==='enabled'&&(p.quota.remainingPct===null||p.quota.remainingPct>0)&&p.capabilities.isFreeTier&&['gemini','groq','openrouter'].includes(p.id));
  const activeAgent=ready.find(p=>p.id===agent)||ready[0];
  const visible=workspace.files.filter(f=>f.folder===folder);
  const explicitNames=referencedNames(task);
  const automatic=explicitNames.flatMap(n=>{
    const candidates=workspace.files.filter(f=>f.name.toLowerCase()===n);
    const local=candidates.filter(f=>f.folder===folder);
    return local.length===1?local:candidates.length===1?candidates:[];
  });
  const unresolved=explicitNames.filter(n=>!workspace.files.some(f=>f.name.toLowerCase()===n&&(selected.includes(f.id)||automatic.some(a=>a.id===f.id))));
  const candidateFiles=workspace.files.filter(f=>selected.includes(f.id)||automatic.some(a=>a.id===f.id));
  const sensitive=(f:FileItem)=>!isWorkspaceTextName(f.name)||/(?:gsk_[A-Za-z0-9]{20,}|sk-(?:ant-|or-)?[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}|mstrl_[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{25,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(f.content);
  const chosen=candidateFiles.filter(f=>!sensitive(f));
  const excluded=candidateFiles.length-chosen.length;
  const context=chosen.map(f=>'FILE '+f.folder+'/'+f.name+' ('+f.content.length+' chars)\n'+f.content).join('\n\n').slice(0,15000);
  const researchContext=research.map(r=>r.title+' (https://en.wikipedia.org/?curid='+r.pageid+')\n'+r.snippet).join('\n\n').slice(0,3000);
  const historyTotal=workspace.history.reduce((n,x)=>n+x.tokens,0);
  useEffect(()=>{try{localStorage.setItem(storageKey,JSON.stringify(workspace));}catch{setStatus('Local storage full. Export a backup.');}},[workspace,storageKey]);
  useEffect(()=>{return()=>abortRef.current?.abort();},[]);
  useEffect(()=>{if(!full)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setFull(false);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[full]);
  useEffect(()=>{if(tool==='drive')prepareDrive().then(()=>setGisReady(true)).catch(e=>setStatus(e.message));},[tool]);
  useEffect(()=>{if(!driveToken)return;const ms=Math.max(0,driveToken.expiresAt-Date.now());const t=setTimeout(()=>{setDriveToken(null);setBackups([]);setStatus('Drive authorization expired. Reconnect to save or restore.');},ms);return()=>clearTimeout(t);},[driveToken]);
  function updateWorkspace(next:Workspace){try{setWorkspace(normalize(next));return true;}catch(e){setStatus(e instanceof Error?e.message:'Save failed.');return false;}}
  function openFile(f:FileItem){setFolder(f.folder);setActive(f.id);setName(f.name);setDraft(f.content);setTool(/\.(html|css|js|ts|py|cpp|h|json|ini|md)$/i.test(f.name)?'code':'notepad');}
  function newFile(ext='txt'){setActive(null);setName('untitled.'+ext);setDraft('');setTool(ext==='txt'?'notepad':'code');}
  function saveFile(content=draft,filename=name,targetFolder=folder,existing=active){
    if(content.length>fileLimit){setStatus('File exceeds the 100,000 character limit.');return;}
    const f:FileItem={id:existing||uid(),folder:targetFolder,name:fileName(filename),content,updated:stamp()};
    const files=[f,...workspace.files.filter(x=>x.id!==f.id)];
    if(files.length>200){setStatus('Workspace file limit reached.');return;}
    if(updateWorkspace({...workspace,files})){setFolder(targetFolder);setActive(f.id);setName(f.name);setDraft(f.content);setStatus('Saved '+f.name+' in '+targetFolder);}
  }
  async function importFiles(list:FileList|null){
    if(!list)return;const incoming:FileItem[]=[];
    for(const f of Array.from(list).slice(0,20)){
      if(f.size>fileLimit||!(/\.(txt|md|json|csv|html|css|js|ts|tsx|py|cpp|h|hpp|ini|xml|yaml|yml|log|glsl|usf)$/i.test(f.name)))continue;
      incoming.push({id:uid(),folder,name:fileName(f.name),content:(await f.text()).slice(0,fileLimit),updated:stamp()});
    }
    if(!incoming.length){setStatus('No supported text/code files under 100 KB were selected.');return;}
    if(workspace.files.length+incoming.length>200){setStatus('Workspace file limit reached.');return;}
    if(updateWorkspace({...workspace,files:[...incoming,...workspace.files]}))setStatus('Imported '+incoming.length+' text files.');
  }
  function restore(value:unknown){
    const next=normalize(value);
    if(!window.confirm('Replace this browser workspace with the selected backup? Export your current work first if needed.'))return;
    if(updateWorkspace(next)){setActive(null);setDraft('');setSelected([]);setAnswer(null);setStatus('Workspace restored.');}
  }
  async function searchWiki(){
    if(!query.trim()||searching)return;
    setSearching(true);setStatus('Searching public Wikipedia articles…');
    try{
      const url='https://en.wikipedia.org/w/api.php?'+new URLSearchParams({action:'query',list:'search',srsearch:query.slice(0,200),srlimit:'6',format:'json',origin:'*'});
      const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('Search HTTP '+r.status);
      const data=await r.json();
      const results:SearchItem[]=(data.query?.search||[]).slice(0,6).map((x:{title:string;pageid:number;snippet:string})=>({title:String(x.title),pageid:Number(x.pageid),snippet:String(x.snippet||'').replace(/<[^>]*>/g,'').slice(0,600)}));
      setSearchResults(results);setStatus(results.length?'Select useful results to include in an AI task.':'No search results.');
    }catch(e){setStatus(e instanceof Error?e.message:'Search unavailable.');}finally{setSearching(false);}
  }
  function storeGeneratedFiles(result:Answer,targetFolder:string):string[]{
    const proposed=Array.isArray(result.files)?result.files.slice(0,5):[];
    const current=workspaceRef.current;
    const occupied=new Set(current.files.filter(f=>f.folder===targetFolder).map(f=>f.name.toLowerCase()));
    const nextFiles:FileItem[]=[];
    for(const f of proposed){
      if(!f||typeof f.name!=='string'||typeof f.content!=='string'||!isWorkspaceTextName(f.name)||f.content.length>fileLimit)continue;
      if(sensitive({id:'',folder:targetFolder,name:f.name,content:f.content,updated:''}))continue;
      let nextName=f.name;let i=2;
      const dot=f.name.lastIndexOf('.');
      while(occupied.has(nextName.toLowerCase())){nextName=f.name.slice(0,dot).slice(0,70)+'-'+i+f.name.slice(dot);i++;}
      occupied.add(nextName.toLowerCase());
      nextFiles.push({id:uid(),folder:targetFolder,name:nextName,content:f.content,updated:stamp()});
    }
    if(!nextFiles.length)return [];
    if(current.files.length+nextFiles.length>200)throw Error('Workspace file limit reached.');
    const next=normalize({...current,files:[...nextFiles,...current.files]});
    localStorage.setItem(storageKey,JSON.stringify(next));
    workspaceRef.current=next;setWorkspace(next);
    setFolder(targetFolder);setTool('files');
    setSelected(nextFiles.map(f=>f.id));
    const names=nextFiles.map(f=>targetFolder+'/'+f.name);
    setCreatedFiles(names);names.forEach(n=>logAction('Created '+n));
    return names;
  }
  async function runAgent(){
    if(busy||!activeAgent||!task.trim())return;
    const participants=together?ready.slice(0,3):[activeAgent];
    const create=autoCreate&&wantsCreation(task);
    const targetFolder=together?'shared':folders.includes(activeAgent.id)?activeAgent.id:'shared';
    const names=participants.map(p=>p.name).join(', ');
    const contextDescription=chosen.map(f=>f.folder+'/'+f.name).join(', ');
    if((chosen.length||research.length||create)&&!window.confirm(
      'Run task with '+names+'?'+(chosen.length?'\nSend file contents: '+contextDescription:'')+
      (research.length?'\nSend '+research.length+' selected research excerpts.':'')+
      (create?'\nAllow new text/code files in '+targetFolder+' (no overwrite, deletion or execution).':'')+
      '\nDo not send passwords, API keys or personal information.'))return;
    setBusy(true);setAnswer(null);setAgentResults([]);setCreatedFiles([]);setPhase('Reading workspace context');setStatus('');
    logAction('Started '+(together?'Together: '+names:activeAgent.name));
    chosen.forEach(f=>logAction('Read '+f.folder+'/'+f.name));
    if(unresolved.length)logAction('Not found or ambiguous: '+unresolved.join(', '));
    if(excluded)logAction('Excluded '+excluded+' potentially sensitive or unsupported files');
    const controller=new AbortController();abortRef.current=controller;
    const timeout=setTimeout(()=>controller.abort(),together?55000:25000);
    const history:Entry[]=[];
    const purpose=tool==='settings'||tool==='drive'?'files':tool;
    const runTask=task.slice(0,8000);
    const fileContext='Available approved file content (may be truncated to 15,000 characters):\n'+context+
      '\nUnavailable/ambiguous explicitly named files: '+(unresolved.join(', ')||'none')+
      '\nSelected research:\n'+researchContext;
    async function requestAgent(p:AIProviderConfig,peerDrafts='',isConnector=false):Promise<Answer>{
      const res=await apiFetch('/api/workspace/task',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({
        providerId:p.id,purpose,task:runTask,preferences:workspace.profiles[p.id]||'',
        context:fileContext,language,createFiles:create,peerDrafts,
      })});
      const data=await res.json().catch(()=>({error:'Unexpected backend response.'}));
      if(!res.ok||typeof data.answer!=='string')throw Error(data.error||'HTTP '+res.status);
      const result=data as Answer;
      history.push({id:uid(),agent:p.id,tool:isConnector?'connector':tool,task:runTask.slice(0,200),model:result.model,tokens:result.tokens,tokenSource:result.tokenSource,estimatedCostUsd:result.estimatedCostUsd,actualCostUsd:result.actualCostUsd,at:stamp()});
      return result;
    }
    try{
      setPhase(together?'Agents working in parallel':'Working on '+tool);
      const results=await Promise.all(participants.map(async p=>{
        try{
          const result=await requestAgent(p);
          const item:AgentResult={id:p.id,name:p.name,result};
          setAgentResults(prev=>[...prev,item]);logAction(p.name+' completed draft');
          return item;
        }catch(e){
          const item:AgentResult={id:p.id,name:p.name,error:e instanceof Error?e.message:'Request failed.'};
          setAgentResults(prev=>[...prev,item]);logAction(p.name+' failed: '+item.error);
          return item;
        }
      }));
      if(controller.signal.aborted)throw Error('Task stopped.');
      const success=results.filter((x):x is AgentResult&{result:Answer}=>!!x.result);
      if(!success.length)throw Error('No agent returned a result. '+results.map(x=>x.name+': '+x.error).join('; '));
      let result=success[0].result;
      let allowSave=true;
      if(together&&success.length>1){
        const connector=participants.find(p=>p.roles.includes('connector')&&success.some(x=>x.id===p.id))||participants.find(p=>p.id===success[0].id)!;
        setPhase(connector.name+' is combining '+success.length+' drafts');
        logAction('Connector: '+connector.name+' reviewing '+success.length+' drafts');
        const peers=success.map(x=>JSON.stringify({agent:x.name,answer:x.result.answer,files:x.result.files||[]})).join('\n').slice(0,18000);
        try{
          result=await requestAgent(connector,peers,true);
          logAction('Synthesis completed');
        }catch(e){
          if(controller.signal.aborted)throw e;
          allowSave=false;
          result={...result,answer:'Synthesis failed. Independent drafts are available below.\n\n'+success.map(x=>x.name+':\n'+x.result.answer).join('\n\n'),files:[]};
          logAction('Synthesis failed; independent drafts retained');
        }
      }else if(together){
        logAction('Only '+success[0].name+' answered; independent agreement not established');
      }
      if(controller.signal.aborted)throw Error('Task stopped.');
      const total=history.reduce((n,x)=>n+x.tokens,0);
      result={...result,tokens:total,tokenSource:history.every(x=>x.tokenSource==='reported')?'reported':'mixed / estimated',estimatedCostUsd:history.reduce((n,x)=>n+x.estimatedCostUsd,0),actualCostUsd:history.every(x=>x.actualCostUsd!==null)?history.reduce((n,x)=>n+(x.actualCostUsd||0),0):null};
      setAnswer(result);
      if(create&&allowSave){
        const created=storeGeneratedFiles(result,targetFolder);
        if(created.length){setPhase('Created '+created.length+' file(s)');setStatus('Saved: '+created.join(', '));}
        else {setPhase('No valid file action returned');setStatus('The agent did not return valid file data. Retry or save the draft manually.');}
      }else setPhase('Task complete — review result');
    }catch(e){
      setPhase('');setStatus(controller.signal.aborted?'Request stopped or timed out.':e instanceof Error?e.message:'Agent request failed.');
    }finally{
      if(history.length)setWorkspace(prev=>({...prev,history:[...history.reverse(),...prev.history].slice(0,100)}));
      clearTimeout(timeout);setBusy(false);abortRef.current=null;
    }
  }
  const token=driveToken&&driveToken.expiresAt>Date.now()?driveToken.token:null;
  async function driveAction(fn:(t:string)=>Promise<void>){if(!token){setStatus('Connect Google Drive first.');return;}setDriveBusy(true);try{await fn(token);}catch(e){setStatus(e instanceof Error?e.message:'Drive operation failed.');}finally{setDriveBusy(false);}}
  async function connect(){setDriveBusy(true);try{const result=await authorizeDrive(clientId.trim());setDriveToken(result);localStorage.setItem(storageKey+'.oauthClient',clientId.trim());setBackups(await listBackups(result.token));setStatus('Google Drive authorized for app-created files.');}catch(e){setStatus(e instanceof Error?e.message:'Drive connection failed.');}finally{setDriveBusy(false);}}
  async function pickFromDrive(t:string){
    localStorage.setItem(storageKey+'.pickerKey',pickerKey.trim());
    localStorage.setItem(storageKey+'.projectNumber',projectNumber.trim());
    const ids=await chooseDriveFiles(t,pickerKey.trim(),projectNumber.trim());
    if(!ids.length)return;
    const target=folder;
    const imported:FileItem[]=[];const errors:string[]=[];
    for(const id of ids){
      try{
        const f=await importDriveText(t,id);
        const item={id:uid(),folder:target,name:fileName(f.name),content:f.content,updated:stamp()};
        if(sensitive(item))throw Error('Potentially sensitive or unsupported file excluded.');
        imported.push(item);
      }catch(e){errors.push(e instanceof Error?e.message:'Import failed.');}
    }
    const current=workspaceRef.current;
    if(current.files.length+imported.length>200)throw Error('Workspace file limit reached.');
    if(imported.length){
      const next=normalize({...current,files:[...imported,...current.files]});
      localStorage.setItem(storageKey,JSON.stringify(next));workspaceRef.current=next;setWorkspace(next);
      setSelected(imported.map(f=>f.id));setTool('files');
      imported.forEach(f=>logAction('Imported from Drive: '+f.name));
    }
    setStatus('Imported '+imported.length+' file(s).'+(errors.length?' '+errors.join('; '):''));
  }
  async function sendFilesToDrive(t:string,files:FileItem[]){
    if(!files.length){setStatus('Select files first.');return;}
    if(!window.confirm('Create '+files.length+' new private Drive file(s) in your APIK workspace folder? Existing files will not be overwritten.'))return;
    let count=0;const errors:string[]=[];
    for(const f of files.slice(0,20)){
      try{if(sensitive(f))throw Error('Sensitive or unsupported file excluded: '+f.name);await uploadWorkspaceFile(t,f.folder,f.name,f.content);count++;logAction('Uploaded to Drive: '+f.folder+'/'+f.name);}
      catch(e){errors.push(e instanceof Error?e.message:'Upload failed.');}
    }
    setStatus('Uploaded '+count+' file(s).'+(errors.length?' '+errors.join('; '):''));
  }
  const toolName=apps.find(x=>x.id===tool)?.name||tool;
  const agentAnimation=busy?(tool==='browser'?'searching':tool==='code'||tool==='blender'||tool==='unreal'?'coding':'writing'):answer?'finishing':'idle';
  return <section className={full?'fixed inset-2 z-[70] overflow-y-auto rounded-xl border border-yellow-500/60 bg-[#080808] p-3':'rounded-2xl border border-yellow-500/30 bg-[#080808] p-3 lg:p-5'} style={{borderColor:workspace.accent+'66'}}>
    <header className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-3"><Monitor size={30} style={{color:workspace.accent}}/><div><h2 className="text-xl font-bold">{workspace.displayName}</h2><p className="text-xs text-neutral-400">Private workspace · file operations · agent collaboration</p></div></div>
      <div className="flex gap-2"><button className={button} onClick={()=>setFull(v=>!v)}>{full?<Minimize2 size={15}/>:<Maximize2 size={15}/>} {full?'Restore':'Fullscreen'}</button><button className={button} onClick={()=>download('APIKs-workspace.json',JSON.stringify(workspace,null,2),'application/json')}><Download size={15}/> Backup</button></div>
    </header>
    <div className="grid gap-3 lg:grid-cols-[210px_minmax(0,1fr)_320px]">
      <aside className="rounded-xl border border-neutral-800 bg-[#101010] p-3">
        <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">{apps.map(({id,name,Icon,subtitle})=><button key={id} onClick={()=>setTool(id)} className={'flex items-center gap-2 text-left rounded-lg p-2.5 border '+(tool===id?'border-yellow-500 bg-yellow-500/10':'border-neutral-800 hover:border-neutral-500')}><Icon size={20} style={{color:workspace.accent}}/><div className="min-w-0"><div className="text-xs font-semibold">{name}</div><div className="text-[10px] text-neutral-500 truncate">{subtitle}</div></div></button>)}</div>
        <div className="mt-4 border-t border-neutral-800 pt-3 text-xs text-neutral-400">Connected agents</div>
        <div className="mt-2 space-y-2">{ready.map(p=><button key={p.id} disabled={busy} onClick={()=>{setTogether(false);setAgent(p.id);setFolder(folders.includes(p.id)?p.id:'shared');}} className="flex w-full items-center gap-2 rounded-lg border border-neutral-800 p-2"><RobotAvatar remainingPct={p.quota.remainingPct} animation={(together&&busy)||activeAgent?.id===p.id?agentAnimation:'idle'} size={34} label={p.name}/><span className="text-xs">{p.name}</span>{activeAgent?.id===p.id&&<span className="ml-auto text-[10px] text-yellow-400">SELECTED</span>}</button>)}</div>
      </aside>
      <main className="min-w-0 rounded-xl border border-neutral-800 bg-[#101010] overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800 px-3 py-2.5"><span className="font-semibold text-sm">{toolName}</span><span className="text-xs text-neutral-500">Workspace / {folder}</span></div>
        <div className="p-3 sm:p-4 min-h-[530px] space-y-3">
          {tool==='files'&&<>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{folders.map(id=><button key={id} onClick={()=>setFolder(id)} className={'rounded-xl border p-3 text-left '+(folder===id?'border-yellow-500 bg-yellow-500/10':'border-neutral-800 bg-[#141414]')}><Folder size={28} color={workspace.accent}/><div className="text-sm capitalize mt-1">{id}</div><div className="text-xs text-neutral-500">{workspace.files.filter(f=>f.folder===id).length} files</div></button>)}</div>
            <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>newFile()}><Plus size={14}/> New text file</button><button className={button} onClick={()=>importRef.current?.click()}><Upload size={14}/> Import files</button><button className={button} disabled={driveBusy||busy} onClick={()=>setTool('drive')}><HardDrive size={14}/> Google Drive</button>{token&&<button className={button} disabled={driveBusy||busy||!chosen.length} onClick={()=>void driveAction(t=>sendFilesToDrive(t,chosen))}>Upload selected to Drive</button>}</div>
            {visible.length===0&&<p className="text-neutral-500 text-sm">This folder is empty. Create a file or import text from your computer or Google Drive.</p>}
            {visible.map(f=><div key={f.id} className="flex items-center gap-2 border border-neutral-800 rounded-lg p-2"><input type="checkbox" checked={selected.includes(f.id)} onChange={()=>setSelected(v=>v.includes(f.id)?v.filter(x=>x!==f.id):[...v,f.id])} aria-label={'Include '+f.name+' in AI task'}/><button className="min-w-0 flex-1 text-left text-sm truncate" onClick={()=>openFile(f)}><FileText className="inline mr-2" size={15}/>{f.name}</button><button className={button} title="Download" onClick={()=>download(f.name,f.content)}><Download size={14}/></button><button className={button} title="Delete file" onClick={()=>{if(window.confirm('Delete '+f.name+'?')){setWorkspace(p=>({...p,files:p.files.filter(x=>x.id!==f.id)}));setSelected(p=>p.filter(x=>x!==f.id));if(active===f.id){setActive(null);setDraft('');}}}}><Trash2 size={14}/></button></div>)}
          </>}
          {(tool==='notepad'||tool==='code')&&<>
            <div className="flex gap-2 flex-wrap"><button className={button} onClick={()=>setTool('files')}><ArrowLeft size={14}/> Files</button><button className={button} onClick={()=>newFile(tool==='code'?'js':'txt')}><Plus size={14}/> New</button><button className={primary} onClick={()=>saveFile()}><Save size={14}/> Save</button><button className={button} onClick={()=>download(fileName(name),draft)}><Download size={14}/> Download</button></div>
            <input className={field} value={name} onChange={e=>setName(e.target.value)} aria-label="File name"/>
            <textarea className={field+' font-mono resize-y min-h-[380px] leading-relaxed'} value={draft} maxLength={fileLimit} onChange={e=>setDraft(e.target.value)} placeholder="Write text or code here. Save before closing." spellCheck={false}/>
            <div className="text-xs text-neutral-500">{draft.length.toLocaleString()} characters · Files are edited as text; programs are not executed.</div>
          </>}
          {tool==='browser'&&<>
            <h3 className="font-semibold">Research browser</h3><p className="text-xs text-neutral-400">Search public Wikipedia. Select excerpts to send to an agent. Open full articles in a separate tab.</p>
            <form onSubmit={e=>{e.preventDefault();void searchWiki();}} className="flex gap-2"><input className={field} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search a topic"/><button className={primary} disabled={searching||!query.trim()}><Search size={15}/> {searching?'Searching…':'Search'}</button></form>
            {searchResults.map(r=><div key={r.pageid} className="rounded-xl border border-neutral-800 bg-[#171717] p-3"><label className="flex items-start gap-2"><input type="checkbox" checked={research.some(x=>x.pageid===r.pageid)} onChange={()=>setResearch(v=>v.some(x=>x.pageid===r.pageid)?v.filter(x=>x.pageid!==r.pageid):[...v.slice(-5),r])}/><span className="font-semibold text-sm">{r.title}</span></label><p className="mt-1 text-xs text-neutral-300">{r.snippet}</p><a className="text-xs text-yellow-400 inline-flex gap-1 mt-2" href={'https://en.wikipedia.org/?curid='+r.pageid} target="_blank" rel="noopener noreferrer">Read article <ExternalLink size={12}/></a></div>)}
            <p className="text-xs text-neutral-500">This is a research tool, not a remote browser or unrestricted automated web crawler.</p>
          </>}
          {(tool==='blender'||tool==='unreal')&&<>
            <div className="flex items-center gap-3"><Box size={42} color={workspace.accent}/><div><h3 className="font-bold text-lg">{tool==='blender'?'Blender project studio':'Unreal Engine project studio'}</h3><p className="text-xs text-neutral-400">Design, plan, generate text assets and review code.</p></div></div>
            <p className="rounded-lg border border-yellow-600/30 bg-yellow-500/5 p-3 text-sm text-neutral-300">Native application not installed on this web server. The AI can draft instructions, scripts, project structures and asset specifications. You can export files and review them in the desktop application on a compatible computer.</p>
            <div className="grid gap-2 sm:grid-cols-2">{(tool==='blender'?['Design a low-poly environment','Draft a Blender Python scene','Plan materials and lighting','Create an animation storyboard']:['Plan a small game prototype','Draft a C++ actor class','Design a Blueprint workflow','Plan assets and level layout']).map(t=><button className={button} key={t} onClick={()=>setTask(t)}>{t}</button>)}</div>
            <a className="inline-flex items-center gap-2 text-yellow-400 text-sm" href={tool==='blender'?'https://docs.blender.org/manual/en/latest/':'https://dev.epicgames.com/documentation/en-us/unreal-engine/'} target="_blank" rel="noopener noreferrer">Official documentation <ExternalLink size={14}/></a>
          </>}
          {tool==='settings'&&<>
            <label className="block text-xs text-neutral-400">Computer name<input className={field+' mt-1'} maxLength={40} value={workspace.displayName} onChange={e=>setWorkspace(p=>({...p,displayName:e.target.value}))}/></label>
            <label className="flex gap-2 items-center text-xs text-neutral-400">Accent color <input type="color" value={workspace.accent} onChange={e=>setWorkspace(p=>({...p,accent:e.target.value}))}/></label>
            <h3 className="font-semibold">Per-agent memory & work instructions</h3><p className="text-xs text-neutral-400">Write preferred languages, coding conventions, project goals and how each agent should work. These instructions are saved and included in that agent's future workspace tasks; this is not model training.</p>
            {ready.map(p=><label key={p.id} className="block text-sm">{p.name}<textarea className={field+' mt-1 min-h-24'} maxLength={3000} value={workspace.profiles[p.id]||''} onChange={e=>setWorkspace(w=>({...w,profiles:{...w.profiles,[p.id]:e.target.value}}))}/></label>)}
          </>}
          {tool==='drive'&&<>
            <h3 className="font-semibold">Google Drive storage</h3><p className="text-sm text-neutral-400">Back up folders, files, personal instructions and workspace task history. Drive access is limited to files created by or explicitly authorized for this app. No account password is required.</p>
            <label className="block text-xs text-neutral-400">Google Web OAuth client ID (not a secret)<input className={field+' mt-1'} value={clientId} onChange={e=>setClientId(e.target.value)} placeholder="…apps.googleusercontent.com" autoComplete="off"/></label>
            <p className="text-xs text-neutral-500">Connect using a Web OAuth client from a Google Cloud project you own or are authorized to manage. Its authorized origin must match this site. Google consent and the Firebase login are separate.</p>
            <details className="rounded-lg border border-neutral-800 p-3 text-xs"><summary className="cursor-pointer text-yellow-300">Google Drive setup · one time</summary><ol className="list-decimal pl-5 space-y-2 mt-2 text-neutral-300"><li>Enable Google Drive API and Google Picker API in your Google Cloud project.</li><li>Create a Web OAuth client. Add <code className="text-yellow-300">{window.location.origin}</code> to Authorized JavaScript origins. Configure your consent screen and approved test account if required.</li><li>Copy the OAuth client ID here (not the client secret).</li><li>For the file picker, enter the project number and a browser API key restricted to Drive and Picker APIs and your website plus https://docs.google.com/*.</li></ol><a className="inline-flex mt-3 text-yellow-300" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">Open Google Cloud credentials</a></details>
            <div className="flex flex-wrap gap-2"><button className={primary} disabled={!gisReady||driveBusy||!clientId.trim()} onClick={()=>void connect()}><HardDrive size={14}/> {token?'Reconnect':'Connect Drive'}</button>{token&&<button className={button} onClick={()=>{disconnectDrive(token);setDriveToken(null);setBackups([]);setStatus('Drive disconnected.');}}>Disconnect</button>}</div>
            <div className="flex flex-wrap gap-2"><button className={button} disabled={!token||driveBusy} onClick={()=>void driveAction(async t=>{if(!window.confirm('Upload a private backup of this workspace to your Google Drive?'))return;await saveBackup(t,workspace);setBackups(await listBackups(t));setStatus('Backup saved to Google Drive.');})}><Save size={14}/> Save to Drive</button><button className={button} disabled={!token||driveBusy} onClick={()=>void driveAction(async t=>{setBackups(await listBackups(t));setStatus('Backup list refreshed.');})}><RefreshCw size={14}/> Refresh backups</button></div>
            <div className="border-t border-neutral-800 pt-3 space-y-2"><h4 className="font-semibold text-sm">Import existing Drive files</h4><p className="text-xs text-neutral-400">Choose individual files in Google's picker. Text/code files and Google Docs text exports are supported. Each file is imported into the current workspace folder.</p>
              <label className="block text-xs text-neutral-400">Restricted browser API key<input className={field+' mt-1'} value={pickerKey} onChange={e=>setPickerKey(e.target.value)} autoComplete="off" placeholder="Google Picker browser key"/></label>
              <label className="block text-xs text-neutral-400">Cloud project number<input className={field+' mt-1'} value={projectNumber} onChange={e=>setProjectNumber(e.target.value)} placeholder="Numeric project number"/></label>
              <button className={primary} disabled={!token||driveBusy||busy||!pickerKey.trim()||!projectNumber.trim()} onClick={()=>void driveAction(pickFromDrive)}><Folder size={14}/> Choose files from Drive</button>
              <button className={button} disabled={!token||driveBusy||busy||!chosen.length} onClick={()=>void driveAction(t=>sendFilesToDrive(t,chosen))}><Upload size={14}/> Upload selected workspace files</button>
            </div>
            {backups.map(f=><div key={f.id} className="flex items-center gap-2 rounded-lg border border-neutral-800 p-2"><span className="flex-1 truncate text-xs">{f.name}</span><button className={button} disabled={driveBusy||!token} onClick={()=>void driveAction(async t=>restore(await readBackup(t,f)))}>Restore</button></div>)}
            <div className="border-t border-neutral-800 pt-3"><h4 className="text-sm font-semibold">Manual backup — works without OAuth</h4><div className="flex flex-wrap gap-2 mt-2"><button className={button} onClick={()=>download('APIKs-workspace.json',JSON.stringify(workspace,null,2),'application/json')}><Download size={14}/> Export JSON</button><button className={button} onClick={()=>restoreRef.current?.click()}><Upload size={14}/> Import backup</button><a className={button} href="https://drive.google.com/" target="_blank" rel="noopener noreferrer">Open Drive <ExternalLink size={14}/></a></div></div>
          </>}
        </div>
      </main>
      <aside className="rounded-xl border border-neutral-800 bg-[#101010] p-3 space-y-3 min-w-0">
        <h3 className="font-semibold text-sm">AI workstation</h3>
        <div className="flex gap-2"><button type="button" className={together?button:primary} disabled={busy} onClick={()=>setTogether(false)}>Single AI</button><button type="button" className={together?primary:button} disabled={busy} onClick={()=>setTogether(true)}>Together · {ready.length}</button></div>
        {together&&<div className="text-xs text-neutral-300">Parallel drafts, then connector synthesis. All participating providers receive the approved context.</div>}
        <div className="flex items-center gap-3 p-3 rounded-xl border border-neutral-800 bg-[#080808]"><RobotAvatar remainingPct={activeAgent?.quota.remainingPct??null} animation={agentAnimation} hasError={!activeAgent} size={60} label={activeAgent?.name||'No agent'}/><div className="min-w-0"><div className="font-bold text-sm">{together?'Together · '+ready.length+' agents':activeAgent?.name||'No connected free agent'}</div><div className="text-xs text-neutral-400">{phase||'Ready for work'}</div></div></div>
        <label className="block text-xs text-neutral-400">Assign agent<select className={field+' mt-1'} value={activeAgent?.id||''} disabled={busy||together||!ready.length} onChange={e=>setAgent(e.target.value)}>{ready.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <textarea className={field+' min-h-28'} value={task} maxLength={8000} onChange={e=>setTask(e.target.value)} placeholder="What should this agent work on?"/>
        <label className="flex gap-2 text-xs text-neutral-300 items-start"><input type="checkbox" checked={autoCreate} disabled={busy} onChange={e=>setAutoCreate(e.target.checked)}/> Allow new file creation when requested</label>
        <div className="text-xs text-neutral-400">Context: {chosen.length} approved candidates · {research.length} research excerpts</div>
        {chosen.map(f=><div key={f.id} className="text-xs text-yellow-300 break-all">{f.folder}/{f.name} {selected.includes(f.id)?'(selected)':'(named in task)'}</div>)}
        {unresolved.length>0&&<div className="text-xs text-red-300">Missing or ambiguous: {unresolved.join(', ')}. Select the correct file if there are duplicates.</div>}
        {excluded>0&&<div className="text-xs text-red-300">Excluded {excluded} potentially sensitive or unsupported files.</div>}
        {chosen.length>0&&<button className={button} onClick={()=>setSelected([])}>Clear file selection</button>}
        {research.length>0&&<button className={button} onClick={()=>setResearch([])}>Clear research selection</button>}
        <div className="flex gap-2"><button className={primary} disabled={busy||!activeAgent||!task.trim()} onClick={()=>void runAgent()}><Play size={14}/> {busy?'Working…':'Run task'}</button>{busy&&<button className={button} onClick={()=>abortRef.current?.abort()}><Square size={14}/> Stop</button>}</div>
        {createdFiles.length>0&&<div className="rounded-lg border border-green-500/40 bg-green-500/5 p-2 text-xs text-green-300"><b>Files created</b>{createdFiles.map(n=><div className="break-all" key={n}>{n}</div>)}</div>}
        {together&&agentResults.length>0&&<div className="space-y-2"><h4 className="font-semibold text-xs">Agent discussion / drafts</h4>{agentResults.map(x=><details key={x.id} className="rounded-lg border border-neutral-700 p-2 text-xs"><summary className="cursor-pointer">{x.name} · {x.result?'Completed':'Error'}</summary><pre className="whitespace-pre-wrap break-words max-h-60 overflow-auto mt-2">{x.result?.answer||x.error}</pre>{x.result?.files?.map(f=><div key={f.name} className="text-yellow-300">{f.name} · proposed</div>)}</details>)}</div>}
        {activity.length>0&&<div className="border border-neutral-800 rounded-lg p-2 max-h-40 overflow-auto text-[11px] text-neutral-400"><b className="text-yellow-300">Computer activity</b>{activity.map((line,i)=><div key={i} className="break-words mt-1">{line}</div>)}</div>}
        {answer&&<div className="space-y-2 border-t border-neutral-800 pt-3"><div className="text-xs text-yellow-400">{together?'Together result':'Agent result'} · {answer.tokens.toLocaleString()} tokens ({answer.tokenSource})</div><div className="text-[10px] text-neutral-400">USD {answer.estimatedCostUsd.toFixed(6)} estimated · {answer.actualCostUsd===null?'Actual unknown':'Actual USD '+answer.actualCostUsd.toFixed(6)}</div><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black p-2 text-xs">{answer.answer}</pre><button className={primary} onClick={()=>{const target=together?'shared':folders.includes(answer.providerId)?answer.providerId:'shared';saveFile(answer.answer,'agent-draft-'+Date.now()+'.txt',target,null);setTool('notepad');}}><Save size={14}/> Save draft to agent folder</button><button className={button} onClick={()=>download('agent-draft.txt',answer.answer)}><Download size={14}/> Export draft</button></div>}
        <div className="border-t border-neutral-800 pt-3 text-xs text-neutral-400">Workspace history · {workspace.history.length} tasks · {historyTotal.toLocaleString()} known/estimated tokens</div>
        {workspace.history.slice(0,5).map(h=><div key={h.id} className="text-xs rounded-lg bg-[#080808] p-2"><span className="text-yellow-400">{h.agent}</span> · {h.tokens} tokens<div className="text-neutral-400 truncate">{h.task}</div></div>)}
      </aside>
    </div>
    <input ref={importRef} type="file" multiple hidden onChange={e=>{void importFiles(e.target.files);e.target.value='';}}/>
    <input ref={restoreRef} type="file" accept=".json,application/json" hidden onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{if(f.size>2000000)throw Error('Backup exceeds 2 MB.');restore(JSON.parse(await f.text()));}catch(err){setStatus(err instanceof Error?err.message:'Import failed.');}}}/>
    {status&&<div role="status" className="mt-3 rounded-lg border border-neutral-700 bg-[#171717] p-3 text-xs text-neutral-200">{status}</div>}
  </section>;
};
