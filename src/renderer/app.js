'use strict';
const $ = id => document.getElementById(id);
const shapes = {
 spark:'<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z"/><path d="m19 3 .7 2.3L22 6l-2.3.7L19 9l-.7-2.3L16 6l2.3-.7L19 3Z"/>',
 video:'<rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3"/>',
 history:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 2"/>',
 settings:'<path d="m9 3-1 3-3 1v4l-2 1 2 2v4l3 1 1 2h5l1-2 3-1v-4l2-2-2-1V7l-3-1-1-3Z"/><circle cx="11.5" cy="12" r="3"/>',
 refresh:'<path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',
 sliders:'<path d="M4 7h5m4 0h7M4 17h9m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6"/>',
 'mic-off':'<path d="M9 9v3a3 3 0 0 0 5 2M9 5a3 3 0 0 1 6 0v5M5 11a7 7 0 0 0 12 5M19 11a7 7 0 0 1-.3 2M12 18v3m-3 0h6M3 3l18 18"/>',
 volume:'<path d="m11 4-6 5H2v6h3l6 5V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
 'volume-off':'<path d="m11 4-6 5H2v6h3l6 5V4Zm5 5 6 6m0-6-6 6"/>',
 play:'<path d="m8 4 12 8-12 8V4Z"/>',pause:'<path d="M8 5v14M16 5v14"/>',stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>','arrow-left':'<path d="M20 12H5m6-6-6 6 6 6"/>',
 camera:'<path d="M4 6h4l2-3h4l2 3h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="12" r="4"/>',
 transcript:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
 briefcase:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12l9 3 9-3M12 12v4"/>',
 folder:'<path d="M3 6V4h6l3 3h9v13H3V6Z"/>',plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
 trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',minimize:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 16h8"/>',maximize:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h8M8 13h5"/>'
};
function icon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(shapes[name] || shapes.spark)+'</svg>'; }
for (const element of document.querySelectorAll('[data-icon]')) element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
function buttonText(id, text, name) { const element=$(id); element.replaceChildren(); if(name)element.insertAdjacentHTML('afterbegin',icon(name)); if(text)element.append(document.createTextNode(text)); }
const api = window.interview || (() => {
 const listeners = new Set(); const events = new EventSource('/events');
 events.onmessage = message => { const value=JSON.parse(message.data); for(const listener of listeners)listener(value); };
 return { desktop:false, onEvent: callback => {listeners.add(callback);return()=>listeners.delete(callback);}, invoke: async(method,params={})=>{const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,params})});const result=await response.json();if(!response.ok)throw new Error(result.error||'操作失败');return result.value;} };
})();
const state={settings:{},model:{},session:null,busy:false,sending:false,speaking:false,paused:false,capture:null,connected:false,recognitionReady:false,camera:null,view:'interview',speechId:null,viewedSession:null,miniMode:false,miniTransition:false};
let deleteTarget = null, deletingSession = false;
let toastTimer, transcriptSignature='', speechSequence=0;
function toast(message){$('toast').textContent=message;$('toast').classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.add('hidden'),5500);}
function active(){return state.session && state.session.status!=='completed';}
function waiting(){return state.busy||state.sending;}
function answerFields(){return [$('answer-text'),$('mini-answer-text')].filter(Boolean);}
function answerText(){return answerFields().map(field=>field.value.trim()).find(Boolean)||'';}
function setAnswerText(value){for(const field of answerFields())field.value=value;}
function syncAnswerFields(source){const value=source?.value||'';for(const field of answerFields())if(field!==source)field.value=value;render();}
function currentQuestionText(){const messages=state.session?.messages||[];const question=messages.filter(m=>m.role==='assistant').at(-1);if(question)return question.text;if(state.session?.status==='preparing')return state.settings.projectPath?'我正在了解你的项目，马上开始。':'我正在准备这一轮面试，马上开始。';return '开始面试后，当前问题会显示在这里。';}
async function setMiniMode(enabled){const next=Boolean(enabled);if(next&&!active()){toast('请先开始面试，再使用小窗模式。');return false;}if(state.miniTransition||state.miniMode===next)return true;state.miniTransition=true;render();try{await api.invoke('window/mini',{enabled:next});state.miniMode=next;state.view='interview';return true;}catch(error){toast('小窗模式暂不可用：'+error.message);return false;}finally{state.miniTransition=false;render();}}
function connection(connected,info){state.connected=connected;if(info)state.model=info;$('sidebar-dot').classList.toggle('online',connected);$('connection-badge').classList.toggle('online',connected);$('connection-badge').replaceChildren();const dot=document.createElement('i');$('connection-badge').append(dot,document.createTextNode(connected?'Codex 已连接':'Codex 未连接'));$('model-name').textContent=state.model.model||'Codex 默认模型';$('model-provider').textContent=state.model.custom?'自定义模型 · '+(state.model.gateway||state.model.provider):'沿用本机 Codex 配置';}
function renderTranscript(){const messages=state.session?.messages||[];const signature=messages.map(m=>m.role+':'+m.text).join('|');if(signature===transcriptSignature)return;transcriptSignature=signature;const list=$('transcript-list');list.replaceChildren();if(!messages.length){const p=document.createElement('p');p.className='empty-small';p.textContent='开始面试后，对话会自动保存在本机。';list.append(p);}for(const message of messages){const entry=document.createElement('div');entry.className='transcript-entry '+(message.role==='user'?'user':'');const label=document.createElement('strong');label.textContent=message.role==='user'?'我的回答':'Alex · 面试官';const text=document.createElement('p');text.textContent=message.text;entry.append(label,text);list.append(entry);}list.scrollTop=list.scrollHeight;$('transcript-count').textContent=messages.filter(m=>m.role==='user').length+' 轮回答';}
function render(){
 document.body.classList.toggle('mini-mode',state.miniMode);
 const s=state.settings;const live=active();const busy=waiting();const completed=state.session?.status==='completed';
 $('role-label').textContent=s.role||'软件开发工程师';const companyParts=[s.company,s.department].filter(Boolean);$('company-label').textContent=companyParts.length?companyParts.join(' · '):'通用行业面试';$('difficulty-label').textContent=(s.difficulty||'标准')+'难度';
 $('project-label').textContent=s.projectPath?s.projectPath.replace(/[\\/]+$/,'').split(/[\\/]/).pop():'还没有选择项目';
 $('project-description').textContent=s.projectPath||'选择项目后，面试官可以结合真实代码和文档追问。';
 buttonText('select-project',s.projectPath?'更换面试项目':'选择面试项目',s.projectPath?'folder':'plus');
 $('source-note').classList.toggle('hidden',!s.sourceThreadId);$('source-note').textContent='沿用背景：'+(s.sourceThreadName||'已选 Codex 会话');
 $('start-session').classList.toggle('hidden',!!live);buttonText('start-session',completed?'开始新一轮面试':'开始语音面试','play');$('start-session').disabled=busy||state.reviewBusy;
 for(const id of ['send-answer','pause-session','finish-session','answer-panel'])$(id).classList.toggle('hidden',!live);
 $('enter-mini').classList.toggle('hidden',!live||state.miniMode);$('enter-mini').disabled=state.miniTransition;
 const hasAnswer=!!answerText();
 const phase=state.capture?.phase;
 const canSend=state.session?.status==='active'&&!busy&&!phase&&hasAnswer;
 $('send-answer').disabled=!canSend;$('mini-send').disabled=!canSend||state.miniTransition;
 buttonText('send-answer',busy?'面试官正在思考…':'发送回答','arrow');buttonText('mini-send',busy?'思考中…':'发送回答','arrow');
 $('quick-settings').disabled=!!live;$('select-project').disabled=!!live;$('reload-config').disabled=!!live||state.reviewBusy;
 for(const id of ['toggle-mic','mini-toggle-mic']){
  const button=$(id);
  button.classList.toggle('hidden',!live);
  button.classList.toggle('recording',phase==='recording');
  button.disabled=phase==='transcribing'||(!phase&&!canRecord());
  buttonText(id,phase==='opening'?'取消开启':phase==='recording'?'说完，转写':phase==='transcribing'?'正在转写…':'开始录音',phase==='recording'?'stop':'mic');
 }
 $('toggle-speaker').classList.toggle('off',s.speakEnabled===false);buttonText('toggle-speaker','',s.speakEnabled===false?'volume-off':'volume');
 buttonText('pause-session','',state.paused?'play':'pause');$('pause-session').title=state.paused?'继续面试':'暂停面试';$('pause-session').setAttribute('aria-label',$('pause-session').title);
 $('finish-session').title=state.busy?'停止生成':'结束并生成复盘';$('finish-session').setAttribute('aria-label',$('finish-session').title);
 document.querySelector('.stage').classList.toggle('thinking',busy);$('interviewer-scene').classList.toggle('speaking',state.speaking);$('answer-panel').classList.toggle('listening',phase==='recording');
 const messages=state.session?.messages||[];const question=messages.filter(m=>m.role==='assistant').at(-1);const questionText=currentQuestionText();
 $('current-question').textContent=questionText;
 $('question-label').textContent=live?'问题 '+String(messages.filter(m=>m.role==='assistant').length||1).padStart(2,'0'):completed?'本轮面试已完成':'一场专属于你的练习';
 let status='准备就绪，按你的节奏开始';
 if(state.session?.status==='reviewing')status='正在整理这轮面试的复盘';
 else if(busy)status='正在思考下一道问题';
 else if(state.speaking)status='Alex 正在说话';
 else if(live&&state.paused)status='面试已暂停';
 else if(phase==='opening')status='正在开启麦克风';
 else if(phase==='recording')status='录音中';
 else if(phase==='transcribing')status='正在转写整段录音';
 else if(live)status='等待你的回答';
 else if(completed)status='本轮已结束，复盘已保存在面试记录中';
 $('status-text').textContent=status;$('mini-status').textContent=status;
 $('mini-question').textContent=questionText;$('mini-question-index').textContent=$('question-label').textContent;
 $('mini-session-label').textContent=[s.company,s.department].filter(Boolean).join(' · ')||'面试进行中';
 buttonText('mini-pause-session','',state.paused?'play':'pause');$('mini-pause-session').title=state.paused?'继续面试':'暂停面试';$('mini-pause-session').setAttribute('aria-label',$('mini-pause-session').title);
 $('mini-finish-session').disabled=state.miniTransition;
 $('mini-view').classList.toggle('hidden',!state.miniMode);
 $('stage-hint').textContent=live?'说完一段再转写，确认文字后发送。':'可录音转写，也可输入文字。';
 $('step-prepare').classList.toggle('current',!state.session);$('step-interview').classList.toggle('current',!!live&&state.session.status!=='reviewing');$('step-review').classList.toggle('current',completed||state.session?.status==='reviewing');
 $('agent-activity').classList.toggle('hidden',!busy);$('session-error').classList.toggle('hidden',!state.session?.lastError);$('session-error-text').textContent=state.session?.lastError||'';$('retry-turn').classList.toggle('hidden',!state.session?.threadId||completed);$('retry-turn').disabled=busy;
 renderTranscript();renderTimer();
}
function renderTimer(){if(active()){const seconds=Math.max(0,Math.floor((Date.now()-new Date(state.session.createdAt).getTime())/1000));$('session-timer').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')+' / '+(state.settings.duration||20)+' 分钟';}else $('session-timer').textContent='预计 '+(state.settings.duration||20)+' 分钟';}
function canRecord(){
 return state.session?.status==='active'&&!waiting()&&!state.speaking&&!state.paused&&state.recognitionReady&&state.view==='interview';
}
async function cancelRecording(){
 const capture=state.capture;
 if(!capture)return;
 state.capture=null;
 clearTimeout(capture.limit);
 if(capture.recorder?.state==='recording')capture.recorder.stop();
 closeMicrophone(capture.stream);
 if(capture.submitted)await api.invoke('speech/cancel-transcription',{id:capture.id}).catch(()=>{});
}
function failRecording(capture,message){
 if(state.capture!==capture)return;
 cancelRecording();
 toast(message);render();
}
async function startRecording(){
 if(!canRecord()||state.capture)return;
 const capture={id:'recording-'+(++speechSequence),phase:'opening'};
 state.capture=capture;render();
 try{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw new Error('当前环境不支持录音。');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
  capture.stream=stream;
  if(state.capture!==capture){closeMicrophone(stream);return;}
  if(!canRecord()){cancelRecording();render();return;}
  const recorder=new MediaRecorder(stream);
  const chunks=[];
  capture.recorder=recorder;
  recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
  recorder.onstop=async()=>{
   closeMicrophone(stream);
   if(state.capture!==capture)return;
   if(capture.phase!=='transcribing'){failRecording(capture,'录音中断，请重新录音。');return;}
   try{
    const recording=new Blob(chunks,{type:recorder.mimeType});
    if(!recording.size)throw new Error('没有录到声音，请重新录音。');
    const wav=await recordingAsWave(recording);
    if(state.capture!==capture)return;
    capture.submitted=true;
    await api.invoke('speech/transcribe',{id:capture.id,wav});
   }catch(error){failRecording(capture,'转写失败：'+error.message);}
  };
  recorder.onerror=()=>failRecording(capture,'录音中断，请重新录音。');
  for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>{
   if(capture.phase==='recording')failRecording(capture,'麦克风已断开，请重新录音。');
  });
  recorder.start();
  capture.phase='recording';
  capture.limit=setTimeout(()=>{
   if(state.capture===capture&&capture.phase==='recording'){
    finishRecording();toast('已录满 5 分钟，正在转写。');
   }
  },MAX_RECORDING_MS);
  render();
 }catch(error){
  const reasons={NotAllowedError:'麦克风权限未开启，请在系统隐私设置中允许麦克风访问。',NotFoundError:'没有检测到麦克风，可以输入文字回答。',NotReadableError:'麦克风无法访问，可能正在被其他应用占用。'};
  failRecording(capture,reasons[error.name]||'无法录音：'+error.message);
 }
}
function finishRecording(){
 const capture=state.capture;
 if(capture?.phase!=='recording')return;
 clearTimeout(capture.limit);
 capture.phase='transcribing';
 capture.recorder.stop();render();
}
async function toggleRecording(){
 if(state.capture?.phase==='recording')finishRecording();
 else if(state.capture?.phase==='opening'){cancelRecording();render();}
 else await startRecording();
}
async function stopSpeaking(){if(!state.speaking)return;state.speechId=null;state.speaking=false;await api.invoke('speech/stop-speaking').catch(error=>toast(error.message));render();}
function speechText(text){return text.replace(/\*\*|__|^#{1,6}\s/gm,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').slice(0,12000);}
async function speak(text){
 if(state.settings.speakEnabled===false||state.paused){await cancelRecording();render();return;}
 const id='speech-'+(++speechSequence);
 state.speechId=id;state.speaking=true;
 const microphoneClosed=cancelRecording();render();
 await microphoneClosed;
 if(state.speechId!==id)return;
 try{await api.invoke('speech/speak',{text:speechText(text),id,voice:state.settings.voiceName,rate:state.settings.speechRate||0});}
 catch(error){if(state.speechId===id){state.speaking=false;state.speechId=null;toast('语音播放失败：'+error.message);render();}}
}
async function sendAnswer(){
 const text=answerText();
 if(!text||waiting()||state.session?.status!=='active'||state.capture)return;
 state.sending=true;render();
 await stopSpeaking();
 setAnswerText('');render();
 try{await api.invoke('session/answer',{text});}
 catch(error){
  const latest=state.session?.messages?.at(-1);
  if(!answerText()&&!(latest?.role==='user'&&latest.text===text))setAnswerText(text);
  toast(error.message);
 }
 finally{state.sending=false;render();}
}
function showView(view){if(view!=='interview'&&active()){state.paused=true;cancelRecording();stopSpeaking();}state.view=view;for(const name of ['interview','history','report','review'])$(name+'-view').classList.toggle('hidden',name!==view);$('nav-interview').classList.toggle('active',view==='interview');$('nav-history').classList.toggle('active',view==='history'||view==='report');$('nav-review').classList.toggle('active',view==='review');$('page-title').textContent={review:'逐问核对',interview:'模拟面试',history:'面试记录',report:'面试复盘'}[view];render();}
async function openSettings(){if(active()){toast('请先结束当前面试，再调整设置。');return;}const s=state.settings;for(const [id,key] of [['setting-role','role'],['setting-company','company'],['setting-department','department'],['setting-project','projectPath'],['setting-context','personalContext'],['setting-style','stylePrompt'],['setting-jd','jobDescription'],['setting-difficulty','difficulty'],['setting-duration','duration']])$(id).value=s[key]??'';const threads=$('setting-thread');threads.replaceChildren(new Option('不导入，仅使用项目资料',''));if(s.sourceThreadId)threads.add(new Option(s.sourceThreadName||s.sourceThreadId,s.sourceThreadId));threads.value=s.sourceThreadId||'';$('setting-voice').value=s.voiceName;$('settings-dialog').showModal();}
async function saveSettings(event){event.preventDefault();const value={...state.settings,role:$('setting-role').value,company:$('setting-company').value.trim(),department:$('setting-department').value.trim(),projectPath:$('setting-project').value.trim(),personalContext:$('setting-context').value,stylePrompt:$('setting-style').value,jobDescription:$('setting-jd').value,difficulty:$('setting-difficulty').value,duration:Number($('setting-duration').value),voiceName:$('setting-voice').value,sourceThreadId:$('setting-thread').value,sourceThreadName:$('setting-thread').value?$('setting-thread').selectedOptions[0].textContent:''};$('save-settings').disabled=true;try{if(value.projectPath)await api.invoke('project/inspect',{path:value.projectPath});state.settings=await api.invoke('settings/save',value);$('settings-dialog').close();render();toast('设置已保存，下一场面试将使用这些资料。');}catch(error){toast(error.message);}finally{$('save-settings').disabled=false;}}
async function history(){
 showView('history');
 try {
  const sessions=await api.invoke('session/history');const list=$('history-list');list.replaceChildren();
  if(!sessions.length){const empty=document.createElement('div');empty.className='history-empty';empty.insertAdjacentHTML('afterbegin',icon('history'));const title=document.createElement('h3');title.textContent='你的第一场练习，值得期待。';const p=document.createElement('p');p.textContent='完成面试后，问答记录和复盘会出现在这里。';empty.append(title,p);list.append(empty);}
  for(const session of sessions){
   const card=document.createElement('div');card.className='history-card';card.dataset.sessionId=session.id;
   const symbol=document.createElement('span');symbol.className='history-icon';symbol.innerHTML=icon('transcript');
   const body=document.createElement('div');const title=document.createElement('h3');title.textContent=session.role;const p=document.createElement('p');p.textContent=new Date(session.createdAt).toLocaleString('zh-CN')+' · '+session.turns+' 轮回答 · '+(session.status==='completed'?'已完成':'保留的记录');body.append(title,p);
   const actions=document.createElement('div');actions.className='history-actions';
   const button=document.createElement('button');button.className='button secondary compact';button.textContent=session.hasReport?'查看复盘':'查看记录';button.addEventListener('click',async()=>{try{showReport(await api.invoke('session/read',{id:session.id}));}catch(error){toast(error.message);}});
   const reviewButton=document.createElement('button');reviewButton.className='button secondary compact';reviewButton.textContent='逐问核对';reviewButton.addEventListener('click',()=>openQuestionReview(session.id));
   const remove=document.createElement('button');remove.className='button secondary compact delete-record';remove.type='button';remove.innerHTML=icon('trash');remove.append(document.createTextNode('删除'));remove.setAttribute('aria-label','删除 '+session.role+' 的面试记录');
   remove.disabled=state.session?.id===session.id&&active();remove.title=remove.disabled?'请先结束当前面试，再删除记录。':'删除这场面试的本地记录';remove.addEventListener('click',()=>confirmDeleteSession(session));
   actions.append(button,reviewButton,remove);card.append(symbol,body,actions);list.append(card);
  }
 }catch(error){toast(error.message);}
}
function confirmDeleteSession(session){
 if(deletingSession)return;deleteTarget=session;
 $('delete-session-summary').textContent=session.role+' · '+new Date(session.createdAt).toLocaleString('zh-CN');
 $('delete-session-error').textContent='';$('delete-session-error').classList.add('hidden');
 $('delete-session-dialog').showModal();$('cancel-delete-session').focus();
}
function setDeletePending(pending){
 deletingSession=pending;$('confirm-delete-session').disabled=pending;$('cancel-delete-session').disabled=pending;
 $('confirm-delete-session').textContent=pending?'正在删除…':'确认删除';
}
$('cancel-delete-session').addEventListener('click',()=>$('delete-session-dialog').close());
$('delete-session-dialog').addEventListener('cancel',event=>{if(deletingSession)event.preventDefault();});
$('delete-session-dialog').addEventListener('close',()=>{deleteTarget=null;});
$('delete-session-form').addEventListener('submit',async event=>{
 event.preventDefault();if(!deleteTarget||deletingSession)return;
 const id=deleteTarget.id;setDeletePending(true);$('delete-session-error').classList.add('hidden');
 try {
  await api.invoke('session/delete',{id});$('delete-session-dialog').close();
  await history();toast('面试记录已删除。');
 }catch(error){$('delete-session-error').textContent=error.message;$('delete-session-error').classList.remove('hidden');}
 finally{setDeletePending(false);}
});
function renderMarkdown(container,text){container.replaceChildren();let code=null,table=null;for(const line of text.split('\n')){if(line.startsWith('~~~')||line.startsWith(String.fromCharCode(96).repeat(3))){if(code){container.append(code);code=null;}else{code=document.createElement('pre');}continue;}if(code){code.textContent+=line+'\n';continue;}if(!line.trim()){table=null;continue;}if(/^\|/.test(line)){if(/^\|[\s:|\-]+\|$/.test(line))continue;if(!table){table=document.createElement('table');container.append(table);}const tr=document.createElement('tr');for(const cell of line.split('|').slice(1,-1)){const td=document.createElement('td');td.textContent=cell.replace(/\*\*/g,'').trim();tr.append(td);}table.append(tr);continue;}table=null;const heading=line.match(/^(#{1,3})\s+(.+)/);const bullet=line.match(/^\s*(?:[-*]|\d+[.)、])\s+(.+)/);const node=document.createElement(heading?'h'+heading[1].length:bullet?'li':/^---+$/.test(line)?'hr':'p');node.textContent=(heading?heading[2]:bullet?bullet[1]:line).replace(/\*\*/g,'');container.append(node);}if(code)container.append(code);}
function showReport(session){state.viewedSession=session;if(!session)return;showView('report');$('report-title').textContent=session.report?'这一轮，收获了什么？':'回看这一轮的交流。';$('report-subtitle').textContent=session.role+' · '+new Date(session.createdAt).toLocaleString('zh-CN');let text=session.report||'# 面试记录\n\n'+session.messages.map(m=>'## '+(m.role==='user'?'我的回答':'面试官')+'\n\n'+m.text).join('\n\n');renderMarkdown($('report-content'),text);}
async function exportReport(){try{if(api.desktop){const result=await api.invoke('report/save',{id:state.viewedSession?.id});if(result)toast('已导出到：'+result.path);}else{const result=await api.invoke('session/export',{id:state.viewedSession?.id});const url=URL.createObjectURL(new Blob([result.markdown],{type:'text/markdown;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=result.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch(error){toast(error.message);}}
api.onEvent(event=>{
 if(event.type==='session-deleted'){
  if(state.viewedSession?.id===event.id){state.viewedSession=null;$('report-content').replaceChildren();$('report-subtitle').textContent='';}
  if(state.view==='report'&&!state.viewedSession)history();
  return;
 }
 if(event.type==='connection'){connection(event.connected,event.info);return;}
 if(event.type==='activity'){$('activity-text').textContent=event.label;return;}
 if(event.type==='state'){
  state.session=event.session;state.busy=event.busy;
  if(state.busy||state.session?.status!=='active')cancelRecording();
  if(state.session?.status==='reviewing')stopSpeaking();
  if(state.session?.status==='completed'&&state.miniMode)setMiniMode(false);
  render();return;
 }
 if(event.type==='assistant'){speak(event.message.text);return;}
 if(event.type!=='speech')return;
 const e=event.event;
 if(e.type==='transcribed'&&e.id===state.capture?.id){
  state.capture=null;
  const text=e.text.trim();
  if(text){const draft=answerText();setAnswerText(draft?draft+'\n'+text:text);}
  else toast('没有听清这段录音，请重录或输入文字。');
  render();
 }
 if(e.type==='spoken'&&e.id===state.speechId){state.speaking=false;state.speechId=null;if(e.error)toast(e.error);render();}
 if(e.type==='speech-error'){
  if(e.action==='transcribe'&&e.id===state.capture?.id)failRecording(state.capture,'转写失败：'+e.message);
  if(e.action==='speak'&&e.id===state.speechId){state.speaking=false;state.speechId=null;toast('语音播放失败：'+e.message);render();}
 }
 if(e.type==='disconnected'){
  if(state.capture?.submitted)failRecording(state.capture,'本机语音服务已退出，请重新录音。');
  if(state.speaking){state.speaking=false;state.speechId=null;toast('本机语音服务已退出。');render();}
 }
});
$('start-session').addEventListener('click',async()=>{if(waiting())return;state.sending=true;state.paused=false;setAnswerText('');render();try{await api.invoke('session/start');}catch(error){toast(error.message);}finally{state.sending=false;render();}});
$('send-answer').addEventListener('click',sendAnswer);$('mini-send').addEventListener('click',sendAnswer);
$('answer-text').addEventListener('input',event=>syncAnswerFields(event.currentTarget));$('mini-answer-text').addEventListener('input',event=>syncAnswerFields(event.currentTarget));
$('enter-mini').addEventListener('click',()=>setMiniMode(true));$('mini-return').addEventListener('click',()=>setMiniMode(false));$('mini-exit').addEventListener('click',()=>setMiniMode(false));$('mini-toggle-mic').addEventListener('click',()=>$('toggle-mic').click());$('mini-pause-session').addEventListener('click',()=>$('pause-session').click());
$('toggle-mic').addEventListener('click',toggleRecording);
$('toggle-speaker').addEventListener('click',async()=>{state.settings.speakEnabled=state.settings.speakEnabled===false;if(state.settings.speakEnabled===false){await stopSpeaking();}render();});
$('pause-session').addEventListener('click',async()=>{state.paused=!state.paused;if(state.paused){const microphoneClosed=cancelRecording();render();await microphoneClosed;await stopSpeaking();}render();});
async function finishSession(){state.paused=true;await cancelRecording();await stopSpeaking();if(state.busy){try{await api.invoke('session/interrupt');toast('本轮已停止，可以重试或结束面试。');}catch(error){toast(error.message);}return;}state.sending=true;render();try{const session=await api.invoke('session/finish');await setMiniMode(false);showReport(session);}catch(error){toast(error.message);}finally{state.sending=false;render();}}
$('finish-session').addEventListener('click',finishSession);$('mini-finish-session').addEventListener('click',finishSession);
$('retry-turn').addEventListener('click',async()=>{state.sending=true;await cancelRecording();render();try{await api.invoke('session/retry');}catch(error){toast(error.message);}finally{state.sending=false;render();}});
$('reload-config').addEventListener('click',async()=>{$('reload-config').disabled=true;try{const info=await api.invoke('codex/reload');connection(true,info);toast('已重新读取当前 Codex 模型配置。');}catch(error){connection(false);toast(error.message);}finally{render();}});
for(const id of ['nav-settings','quick-settings','select-project'])$(id).addEventListener('click',openSettings);
for(const id of ['close-settings','cancel-settings'])$(id).addEventListener('click',()=>$('settings-dialog').close());
$('settings-form').addEventListener('submit',saveSettings);
$('browse-project').addEventListener('click',async()=>{try{const selected=await api.invoke('project/pick');if(selected)$('setting-project').value=selected;else if(!api.desktop)toast('可在上方填写项目文件夹的完整路径。');}catch(error){toast(error.message);}});
$('load-threads').addEventListener('click',async()=>{$('load-threads').disabled=true;$('load-threads').textContent='正在读取…';try{const threads=await api.invoke('codex/threads');const selected=$('setting-thread').value;$('setting-thread').replaceChildren(new Option('不导入，仅使用项目资料',''));for(const thread of threads)$('setting-thread').add(new Option(thread.name+(thread.cwd?' · '+thread.cwd.split(/[\\/]/).pop():''),thread.id));$('setting-thread').value=selected;toast('已读取 '+threads.length+' 个本机会话。');}catch(error){toast(error.message);}finally{$('load-threads').disabled=false;$('load-threads').textContent='读取本机会话';}});
$('nav-interview').addEventListener('click',()=>showView('interview'));$('back-to-room').addEventListener('click',()=>showView('interview'));$('nav-history').addEventListener('click',history);$('refresh-history').addEventListener('click',history);$('export-report').addEventListener('click',exportReport);
function resetCameraPreview(){const video=$('camera-video');if(state.camera)for(const track of state.camera.getTracks())track.stop();state.camera=null;video.pause();video.srcObject=null;video.classList.add('hidden');$('camera-placeholder').classList.remove('hidden');$('camera-caption').classList.add('hidden');buttonText('toggle-camera','开启摄像头','camera');}
async function showCameraPreview(stream){const video=$('camera-video');const track=stream.getVideoTracks()[0];if(!track||track.readyState==='ended')throw new Error('摄像头已授权，但没有可用的视频轨道。');video.srcObject=stream;video.classList.remove('hidden');$('camera-placeholder').classList.add('hidden');$('camera-caption').classList.remove('hidden');await new Promise((resolve,reject)=>{let settled=false;const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve();};const timer=setTimeout(()=>{if(settled)return;settled=true;video.removeEventListener('loadedmetadata',finish);reject(new Error('摄像头已开启，但没有收到视频画面。请关闭占用摄像头的应用后重试。'));},5000);video.addEventListener('loadedmetadata',finish,{once:true});if(video.readyState>=1)finish();});await video.play();if(!video.videoWidth||!video.videoHeight)throw new Error('摄像头已开启，但视频尺寸为 0。请检查系统相机权限或设备。');buttonText('toggle-camera','关闭摄像头','camera');}
function requestCameraStream(){if(!navigator.mediaDevices?.getUserMedia)return Promise.reject(new Error('当前环境不支持摄像头预览。'));const constraints={video:{width:{ideal:640},height:{ideal:400},facingMode:{ideal:'user'}},audio:false};return new Promise((resolve,reject)=>{let settled=false;const timer=setTimeout(()=>{if(settled)return;settled=true;reject(new Error('摄像头权限或设备响应超时，请检查系统相机权限，并关闭占用摄像头的应用后重试。'));},8000);navigator.mediaDevices.getUserMedia(constraints).then(stream=>{if(settled){for(const track of stream.getTracks())track.stop();return;}settled=true;clearTimeout(timer);resolve(stream);}).catch(error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error);});});}
$('toggle-camera').addEventListener('click',async()=>{if(state.camera){resetCameraPreview();return;}const button=$('toggle-camera');button.disabled=true;buttonText('toggle-camera','正在开启…','camera');try{const stream=await requestCameraStream();state.camera=stream;await showCameraPreview(stream);}catch(error){resetCameraPreview();const reasons={NotAllowedError:'摄像头权限未开启，请在系统隐私设置中允许相机访问。',NotFoundError:'没有检测到摄像头，可以继续语音面试。',NotReadableError:'摄像头可能正被其他软件占用。',OverconstrainedError:'摄像头不支持当前画面规格，请重试。'};toast(reasons[error.name]||error.message||'摄像头无法启动。');}finally{button.disabled=false;}});
document.addEventListener('keydown',event=>{if(event.ctrlKey&&event.key==='Enter'&&active()){event.preventDefault();sendAnswer();}});
window.addEventListener('beforeunload',()=>{cancelRecording();if(state.camera)for(const track of state.camera.getTracks())track.stop();});
setInterval(renderTimer,1000);
async function initialize(){try{const result=await api.invoke('bootstrap');state.settings=result.settings;state.session=result.session;state.busy=result.busy;state.reviewBusy=result.reviewBusy;connection(false,result.model);render();api.invoke('codex/connect').then(info=>connection(true,info)).catch(error=>toast('Codex 连接提示：'+error.message));api.invoke('speech/capabilities').then(caps=>{state.recognitionReady=!!caps.recognizers.length;render();const voiceSelect=$('setting-voice');voiceSelect.replaceChildren();for(const voice of caps.voices){voiceSelect.add(new Option((voice.culture.startsWith('zh')?'中文 · ':'')+voice.name,voice.name));}if(!caps.voices.some(v=>v.name===state.settings.voiceName))state.settings.voiceName=caps.voices.find(v=>v.culture==='zh-CN')?.name||caps.voices[0]?.name||'';voiceSelect.value=state.settings.voiceName;if(!caps.recognizers.length)toast('本机没有语音识别组件，仍可输入回答。');}).catch(error=>toast('本机语音服务提示：'+error.message));}catch(error){toast('初始化失败：'+error.message);}}
initialize();
