import React,{useEffect,useRef,useState} from 'react';
import {Monitor,Folder,FileText,Code2,Globe,Box,HardDrive,Settings,Plus,Download,Upload,Play,Square,Save,Trash2,ArrowLeft,Maximize2,Minimize2,RefreshCw,Search,ExternalLink} from 'lucide-react';
import type {AIProviderConfig} from '../types/apiks';
import {RobotAvatar} from './RobotAvatar';
import {apiFetch} from '../firebase/api';
import {prepareDrive,authorizeDrive,disconnectDrive,listBackups,saveBackup,readBackup,type BackupInfo} from '../firebase/workspaceDrive';

type Tool='files'|'notepad'|'browser'|'code'|'blender'|'unreal'|'settings'|'drive';
type FileItem={id:string;folder:string;name:string;content:string;updated:string};
type Entry={id:string;agent:string;tool:string;task:string;model:string;tokens:number;tokenSource:string;estimatedCostUsd:number;actualCostUsd:number|null;at:string};
type Workspace={version:1;files:FileItem[];profiles:Record<string,string>;history:Entry[];displayName:string;accent:string};
type SearchItem={title:string;pageid:number;snippet:string};
type Answer={answer:string;providerId:string;model:string;tokens:number;tokenSource:string;estimatedCostUsd:number;actualCostUsd:number|null;latencyMs:number};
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
  const chosen=workspace.files.filter(f=>selected.includes(f.id));
  const context=chosen.map(f=>f.folder+'/'+f.name+'\n'+f.content).join('\n\n').slice(0,15000);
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
  async function runAgent(){
    if(busy||!activeAgent||!task.trim())return;
    if((chosen.length||research.length)&&!window.confirm('Send the selected text and research excerpts to '+activeAgent.name+'? Do not include passwords, API keys or personal information.'))return;
    setBusy(true);setAnswer(null);setPhase('Reading selected context');setStatus('');
    const controller=new AbortController();abortRef.current=controller;
    const timeout=setTimeout(()=>controller.abort(),25000);
    try{
      setPhase('Working on '+tool);
      const res=await apiFetch('/api/workspace/task',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({providerId:activeAgent.id,purpose:tool==='settings'||tool==='drive'?'files':tool,task:task.slice(0,8000),preferences:workspace.profiles[activeAgent.id]||'',context:context+'\n'+researchContext,language})});
      const data=await res.json().catch(()=>({error:'Unexpected backend response.'}));
      if(!res.ok||typeof data.answer!=='string')throw Error(data.error||'HTTP '+res.status);
      const result=data as Answer;setAnswer(result);setPhase('Draft ready — review before saving');
      const entry:Entry={id:uid(),agent:activeAgent.id,tool,task:task.slice(0,200),model:result.model,tokens:result.tokens,tokenSource:result.tokenSource,estimatedCostUsd:result.estimatedCostUsd,actualCostUsd:result.actualCostUsd,at:stamp()};
      setWorkspace(prev=>({...prev,history:[entry,...prev.history].slice(0,100)}));
    }catch(e){setPhase('');setStatus(controller.signal.aborted?'Request stopped or timed out.':e instanceof Error?e.message:'Agent request failed.');}
    finally{clearTimeout(timeout);setBusy(false);abortRef.current=null;}
  }
  const token=driveToken&&driveToken.expiresAt>Date.now()?driveToken.token:null;
  async function driveAction(fn:(t:string)=>Promise<void>){if(!token){setStatus('Connect Google Drive first.');return;}setDriveBusy(true);try{await fn(token);}catch(e){setStatus(e instanceof Error?e.message:'Drive operation failed.');}finally{setDriveBusy(false);}}
  async function connect(){setDriveBusy(true);try{const result=await authorizeDrive(clientId.trim());setDriveToken(result);localStorage.setItem(storageKey+'.oauthClient',clientId.trim());setBackups(await listBackups(result.token));setStatus('Google Drive authorized for app-created files.');}catch(e){setStatus(e instanceof Error?e.message:'Drive connection failed.');}finally{setDriveBusy(false);}}
  const toolName=apps.find(x=>x.id===tool)?.name||tool;
  const agentAnimation=busy?(tool==='browser'?'searching':tool==='code'||tool==='blender'||tool==='unreal'?'coding':'writing'):answer?'finishing':'idle';
  return <section className={full?'fixed inset-2 z-[70] overflow-y-auto rounded-xl border border-yellow-500/60 bg-[#080808] p-3':'rounded-2xl border border-yellow-500/30 bg-[#080808] p-3 lg:p-5'} style={{borderColor:workspace.accent+'66'}}>
    <header className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-3"><Monitor size={30} style={{color:workspace.accent}}/><div><h2 className="text-xl font-bold">{workspace.displayName}</h2><p className="text-xs text-neutral-400">Private workspace · local text files · connected AI tools</p></div></div>
      <div className="flex gap-2"><button className={button} onClick={()=>setFull(v=>!v)}>{full?<Minimize2 size={15}/>:<Maximize2 size={15}/>} {full?'Restore':'Fullscreen'}</button><button className={button} onClick={()=>download('APIKs-workspace.json',JSON.stringify(workspace,null,2),'application/json')}><Download size={15}/> Backup</button></div>
    </header>
    <div className="grid gap-3 lg:grid-cols-[210px_minmax(0,1fr)_320px]">
      <aside className="rounded-xl border border-neutral-800 bg-[#101010] p-3">
        <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">{apps.map(({id,name,Icon,subtitle})=><button key={id} onClick={()=>setTool(id)} className={'flex items-center gap-2 text-left rounded-lg p-2.5 border '+(tool===id?'border-yellow-500 bg-yellow-500/10':'border-neutral-800 hover:border-neutral-500')}><Icon size={20} style={{color:workspace.accent}}/><div className="min-w-0"><div className="text-xs font-semibold">{name}</div><div className="text-[10px] text-neutral-500 truncate">{subtitle}</div></div></button>)}</div>
        <div className="mt-4 border-t border-neutral-800 pt-3 text-xs text-neutral-400">Connected agents</div>
        <div className="mt-2 space-y-2">{ready.map(p=><button key={p.id} disabled={busy} onClick={()=>{setAgent(p.id);setFolder(folders.includes(p.id)?p.id:'shared');}} className="flex w-full items-center gap-2 rounded-lg border border-neutral-800 p-2"><RobotAvatar remainingPct={p.quota.remainingPct} animation={activeAgent?.id===p.id?agentAnimation:'idle'} size={34} label={p.name}/><span className="text-xs">{p.name}</span>{activeAgent?.id===p.id&&<span className="ml-auto text-[10px] text-yellow-400">SELECTED</span>}</button>)}</div>
      </aside>
      <main className="min-w-0 rounded-xl border border-neutral-800 bg-[#101010] overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800 px-3 py-2.5"><span className="font-semibold text-sm">{toolName}</span><span className="text-xs text-neutral-500">Workspace / {folder}</span></div>
        <div className="p-3 sm:p-4 min-h-[530px] space-y-3">
          {tool==='files'&&<>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{folders.map(id=><button key={id} onClick={()=>setFolder(id)} className={'rounded-xl border p-3 text-left '+(folder===id?'border-yellow-500 bg-yellow-500/10':'border-neutral-800 bg-[#141414]')}><Folder size={28} color={workspace.accent}/><div className="text-sm capitalize mt-1">{id}</div><div className="text-xs text-neutral-500">{workspace.files.filter(f=>f.folder===id).length} files</div></button>)}</div>
            <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>newFile()}><Plus size={14}/> New text file</button><button className={button} onClick={()=>importRef.current?.click()}><Upload size={14}/> Import files</button></div>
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
            <p className="text-xs text-neutral-500">Enable Drive API and configure a Web OAuth client with this site's HTTPS origin. Google must approve the sign-in or allow your test account. The Firebase login remains separate.</p>
            <div className="flex flex-wrap gap-2"><button className={primary} disabled={!gisReady||driveBusy||!clientId.trim()} onClick={()=>void connect()}><HardDrive size={14}/> {token?'Reconnect':'Connect Drive'}</button>{token&&<button className={button} onClick={()=>{disconnectDrive(token);setDriveToken(null);setBackups([]);setStatus('Drive disconnected.');}}>Disconnect</button>}</div>
            <div className="flex flex-wrap gap-2"><button className={button} disabled={!token||driveBusy} onClick={()=>void driveAction(async t=>{if(!window.confirm('Upload a private backup of this workspace to your Google Drive?'))return;await saveBackup(t,workspace);setBackups(await listBackups(t));setStatus('Backup saved to Google Drive.');})}><Save size={14}/> Save to Drive</button><button className={button} disabled={!token||driveBusy} onClick={()=>void driveAction(async t=>{setBackups(await listBackups(t));setStatus('Backup list refreshed.');})}><RefreshCw size={14}/> Refresh backups</button></div>
            {backups.map(f=><div key={f.id} className="flex items-center gap-2 rounded-lg border border-neutral-800 p-2"><span className="flex-1 truncate text-xs">{f.name}</span><button className={button} disabled={driveBusy||!token} onClick={()=>void driveAction(async t=>restore(await readBackup(t,f)))}>Restore</button></div>)}
            <div className="border-t border-neutral-800 pt-3"><h4 className="text-sm font-semibold">Manual backup — works without OAuth</h4><div className="flex flex-wrap gap-2 mt-2"><button className={button} onClick={()=>download('APIKs-workspace.json',JSON.stringify(workspace,null,2),'application/json')}><Download size={14}/> Export JSON</button><button className={button} onClick={()=>restoreRef.current?.click()}><Upload size={14}/> Import backup</button><a className={button} href="https://drive.google.com/" target="_blank" rel="noopener noreferrer">Open Drive <ExternalLink size={14}/></a></div></div>
          </>}
        </div>
      </main>
      <aside className="rounded-xl border border-neutral-800 bg-[#101010] p-3 space-y-3 min-w-0">
        <h3 className="font-semibold text-sm">AI workstation</h3>
        <div className="flex items-center gap-3 p-3 rounded-xl border border-neutral-800 bg-[#080808]"><RobotAvatar remainingPct={activeAgent?.quota.remainingPct??null} animation={agentAnimation} hasError={!activeAgent} size={60} label={activeAgent?.name||'No agent'}/><div className="min-w-0"><div className="font-bold text-sm">{activeAgent?.name||'No connected free agent'}</div><div className="text-xs text-neutral-400">{phase||'Ready for work'}</div></div></div>
        <label className="block text-xs text-neutral-400">Assign agent<select className={field+' mt-1'} value={activeAgent?.id||''} disabled={busy||!ready.length} onChange={e=>setAgent(e.target.value)}>{ready.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <textarea className={field+' min-h-28'} value={task} maxLength={8000} onChange={e=>setTask(e.target.value)} placeholder="What should this agent work on?"/>
        <div className="text-xs text-neutral-400">Context: {chosen.length} selected files · {research.length} research excerpts</div>
        {chosen.length>0&&<button className={button} onClick={()=>setSelected([])}>Clear file selection</button>}
        {research.length>0&&<button className={button} onClick={()=>setResearch([])}>Clear research selection</button>}
        <div className="flex gap-2"><button className={primary} disabled={busy||!activeAgent||!task.trim()} onClick={()=>void runAgent()}><Play size={14}/> {busy?'Working…':'Run task'}</button>{busy&&<button className={button} onClick={()=>abortRef.current?.abort()}><Square size={14}/> Stop</button>}</div>
        {answer&&<div className="space-y-2 border-t border-neutral-800 pt-3"><div className="text-xs text-yellow-400">Agent draft · {answer.tokens.toLocaleString()} tokens ({answer.tokenSource})</div><div className="text-[10px] text-neutral-400">USD {answer.estimatedCostUsd.toFixed(6)} estimated · {answer.actualCostUsd===null?'Actual unknown':'Actual USD '+answer.actualCostUsd.toFixed(6)}</div><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black p-2 text-xs">{answer.answer}</pre><button className={primary} onClick={()=>{const target=folders.includes(answer.providerId)?answer.providerId:'shared';saveFile(answer.answer,'agent-draft-'+Date.now()+'.txt',target,null);setTool('notepad');}}><Save size={14}/> Save draft to agent folder</button><button className={button} onClick={()=>download('agent-draft.txt',answer.answer)}><Download size={14}/> Export draft</button></div>}
        <div className="border-t border-neutral-800 pt-3 text-xs text-neutral-400">Workspace history · {workspace.history.length} tasks · {historyTotal.toLocaleString()} known/estimated tokens</div>
        {workspace.history.slice(0,5).map(h=><div key={h.id} className="text-xs rounded-lg bg-[#080808] p-2"><span className="text-yellow-400">{h.agent}</span> · {h.tokens} tokens<div className="text-neutral-400 truncate">{h.task}</div></div>)}
      </aside>
    </div>
    <input ref={importRef} type="file" multiple hidden onChange={e=>{void importFiles(e.target.files);e.target.value='';}}/>
    <input ref={restoreRef} type="file" accept=".json,application/json" hidden onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;try{if(f.size>2000000)throw Error('Backup exceeds 2 MB.');restore(JSON.parse(await f.text()));}catch(err){setStatus(err instanceof Error?err.message:'Import failed.');}}}/>
    {status&&<div role="status" className="mt-3 rounded-lg border border-neutral-700 bg-[#171717] p-3 text-xs text-neutral-200">{status}</div>}
  </section>;
};
