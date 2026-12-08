// Separate authorization from Firebase login. Access tokens stay in memory.
type TokenResult={access_token?:string;expires_in?:number;error?:string;scope?:string};
type GoogleIdentity={accounts:{oauth2:{initTokenClient:(config:{client_id:string;scope:string;callback:(r:TokenResult)=>void;error_callback:()=>void;include_granted_scopes:boolean})=>{requestAccessToken:(options:{prompt:string})=>void};revoke:(token:string,callback:()=>void)=>void}}};
const scope='https://www.googleapis.com/auth/drive.file';
const google=()=> (window as Window & {google?:GoogleIdentity}).google;
export function prepareDrive():Promise<void>{
  if(google())return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;
    script.onload=()=>google()?resolve():reject(new Error('Google Identity unavailable.'));
    script.onerror=()=>{script.remove();reject(new Error('Google Identity could not load.'));};
    document.head.appendChild(script);
  });
}
export function authorizeDrive(clientId:string):Promise<{token:string;expiresAt:number}>{
  return new Promise((resolve,reject)=>{
    const gis=google();if(!gis){reject(new Error('Google Identity is still loading.'));return;}
    if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId)){reject(new Error('Enter a valid Web OAuth client ID.'));return;}
    const c=gis.accounts.oauth2.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,callback:r=>{
      if(!r.access_token||r.error||!r.scope?.split(' ').includes(scope)){reject(new Error('Drive permission not granted.'));return;}
      resolve({token:r.access_token,expiresAt:Date.now()+Math.max(0,(r.expires_in??3600)-30)*1000});
    },error_callback:()=>reject(new Error('Google authorization was closed or blocked.'))});
    c.requestAccessToken({prompt:'consent'});
  });
}
export function disconnectDrive(token:string){google()?.accounts.oauth2.revoke(token,()=>{});}
async function request<T>(token:string,url:string,init?:RequestInit):Promise<T>{
  const headers=new Headers(init?.headers);headers.set('Authorization','Bearer '+token);
  const response=await fetch(url,{...init,headers,redirect:'error'});
  if(!response.ok)throw new Error('Google Drive HTTP '+response.status+'. Check permission and API settings.');
  return await response.json() as T;
}
export interface BackupInfo{id:string;name:string;modifiedTime:string;size?:string}
export async function listBackups(token:string):Promise<BackupInfo[]>{
  const q="trashed = false and appProperties has { key='apiksWorkspace' and value='v1' }";
  const url='https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q,fields:'files(id,name,modifiedTime,size),nextPageToken',pageSize:'50',orderBy:'modifiedTime desc'});
  const data=await request<{files?:BackupInfo[]}>(token,url);return data.files||[];
}
export async function saveBackup(token:string,workspace:unknown):Promise<BackupInfo>{
  const boundary='apiks_'+Date.now().toString(36)+Math.random().toString(36).slice(2);
  const meta={name:'APIKs-workspace-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json',mimeType:'application/json',appProperties:{apiksWorkspace:'v1'}};
  const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(meta),'--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(workspace),'--'+boundary+'--',''].join('\r\n');
  return request<BackupInfo>(token,'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
}
export async function readBackup(token:string,file:BackupInfo):Promise<unknown>{
  if(!/^[A-Za-z0-9_-]+$/.test(file.id)||Number(file.size||0)>2000000)throw new Error('Invalid or oversized backup.');
  const result=await request<unknown>(token,'https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.id)+'?alt=media');
  return result;
}

// File Picker authorizes only the individual Drive files selected by the user.
type PickerResponse={action:string;[k:string]:unknown};
type PickerView={setMimeTypes:(types:string)=>unknown};
type PickerBuilder={addView:(v:PickerView)=>PickerBuilder;enableFeature:(f:string)=>PickerBuilder;setDeveloperKey:(k:string)=>PickerBuilder;setAppId:(id:string)=>PickerBuilder;setOAuthToken:(t:string)=>PickerBuilder;setOrigin:(origin:string)=>PickerBuilder;setCallback:(cb:(data:PickerResponse)=>void)=>PickerBuilder;build:()=>{setVisible:(visible:boolean)=>void}};
type PickerApi={View:new(id:string)=>PickerView;ViewId:{DOCS:string};PickerBuilder:new()=>PickerBuilder;Feature:{MULTISELECT_ENABLED:string};Action:{PICKED:string;CANCEL:string};Response:{DOCUMENTS:string};Document:{ID:string}};
type PickerWindow=Window & {google?:{picker?:PickerApi};gapi?:{load:(name:string,config:{callback:()=>void;onerror:()=>void;timeout:number;ontimeout:()=>void})=>void}};
let pickerLoading:Promise<PickerApi>|undefined;
function loadPicker():Promise<PickerApi>{
  const w=window as PickerWindow;
  if(w.google?.picker)return Promise.resolve(w.google.picker);
  if(pickerLoading)return pickerLoading;
  pickerLoading=new Promise<PickerApi>((resolve,reject)=>{
    const fail=()=>reject(Error('Google Picker failed to load.'));
    const load=()=>w.gapi?.load('picker',{callback:()=>w.google?.picker?resolve(w.google.picker):fail(),onerror:fail,timeout:12000,ontimeout:fail});
    if(w.gapi){load();return;}
    const script=document.createElement('script');script.src='https://apis.google.com/js/api.js';script.async=true;script.onload=()=>w.gapi?load():fail();script.onerror=fail;document.head.appendChild(script);
  }).catch(e=>{pickerLoading=undefined;throw e;});
  return pickerLoading;
}
export async function chooseDriveFiles(token:string,apiKey:string,projectNumber:string):Promise<string[]>{
  if(!/^[A-Za-z0-9_-]{20,100}$/.test(apiKey)||!/^\d{5,20}$/.test(projectNumber))throw Error('Enter the restricted browser API key and Google Cloud project number.');
  const p=await loadPicker();
  return new Promise((resolve,reject)=>{
    const view=new p.View(p.ViewId.DOCS);
    const picker=new p.PickerBuilder().addView(view).enableFeature(p.Feature.MULTISELECT_ENABLED).setDeveloperKey(apiKey).setAppId(projectNumber).setOAuthToken(token).setOrigin(window.location.origin).setCallback(data=>{
      if(data.action===p.Action.PICKED){
        const docs=data[p.Response.DOCUMENTS];
        const ids=Array.isArray(docs)?docs.slice(0,20).map(d=>d?.[p.Document.ID]).filter((id):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id)):[];
        resolve(ids);
      }else if(data.action===p.Action.CANCEL)resolve([]);
      else if(data.action==='error')reject(Error('Google Picker could not authorize these files.'));
    }).build();
    picker.setVisible(true);
  });
}
export async function importDriveText(token:string,id:string):Promise<{name:string;content:string}>{
  if(!/^[A-Za-z0-9_-]+$/.test(id))throw Error('Invalid Drive file ID.');
  const base='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id);
  const meta=await request<{name:string;mimeType:string;size?:string}>(token,base+'?fields=name,mimeType,size');
  const doc=meta.mimeType==='application/vnd.google-apps.document';
  if(!doc&&(Number(meta.size||0)>100000||!/\.(txt|md|json|csv|html|css|js|ts|tsx|py|cpp|h|hpp|ini|xml|yaml|yml|log|glsl|usf)$/i.test(meta.name)))throw Error('Unsupported or oversized file: '+meta.name);
  const url=doc?base+'/export?mimeType=text%2Fplain':base+'?alt=media';
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok||!response.body)throw Error('Drive import failed: HTTP '+response.status);
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,content='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>100000){await reader.cancel();throw Error('File exceeds the 100 KB workspace limit.');}
      content+=decoder.decode(value,{stream:true});
    }
    content+=decoder.decode();
  }finally{reader.releaseLock();}
  return {name:doc?meta.name+'.txt':meta.name,content};
}
async function workspaceFolder(token:string,folder:string,parent?:string):Promise<string>{
  const label=parent?folder:"APIK's Workspace";
  const tag=parent?'agent-'+folder:'root';
  const q="trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='apiksFolder' and value='"+tag+"' }"+(parent?" and '"+parent+"' in parents":"");
  const existing=await request<{files?:{id:string}[]}>(token,'https://www.googleapis.com/drive/v3/files?'+new URLSearchParams({q,fields:'files(id)',pageSize:'10'}));
  const found=existing.files?.[0]?.id;
  if(found&&/^[A-Za-z0-9_-]+$/.test(found))return found;
  const meta={name:label,mimeType:'application/vnd.google-apps.folder',appProperties:{apiksFolder:tag},...(parent?{parents:[parent]}:{})};
  const created=await request<{id:string}>(token,'https://www.googleapis.com/drive/v3/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)});
  if(!/^[A-Za-z0-9_-]+$/.test(created.id))throw Error('Invalid folder returned by Drive.');
  return created.id;
}
export async function uploadWorkspaceFile(token:string,folder:string,name:string,content:string):Promise<{id:string;name:string}>{
  if(!/^[a-z0-9_-]{1,30}$/.test(folder)||!name||name.length>100||content.length>100000)throw Error('Invalid workspace file.');
  const root=await workspaceFolder(token,'root');
  const parent=await workspaceFolder(token,folder,root);
  const boundary='apiks_'+Date.now().toString(36)+Math.random().toString(36).slice(2);
  const metadata={name,mimeType:'text/plain',parents:[parent],appProperties:{apiksText:'v1'}};
  const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),'--'+boundary,'Content-Type: text/plain; charset=UTF-8','',content,'--'+boundary+'--',''].join('\r\n');
  // Create a new Drive file; never overwrite existing files.
  return request<{id:string;name:string}>(token,'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
}
