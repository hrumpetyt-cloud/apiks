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
