import React, { useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, CheckCircle2, CircleHelp, Clock3, Cloud, Github, LayoutDashboard, Play, RefreshCw, Settings, ShieldCheck, TestTube2, XCircle } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const chartData = [{day:'Mon',passed:38,failed:3},{day:'Tue',passed:44,failed:2},{day:'Wed',passed:41,failed:5},{day:'Thu',passed:49,failed:2},{day:'Fri',passed:52,failed:1},{day:'Sat',passed:46,failed:3},{day:'Sun',passed:57,failed:2}];
const initialRuns = [
  {id:'demo-1',name:'Playwright E2E',status:'completed',conclusion:'success',created_at:new Date(Date.now()-3600000).toISOString(),html_url:'#',head_branch:'main'},
  {id:'demo-2',name:'Playwright E2E',status:'completed',conclusion:'failure',created_at:new Date(Date.now()-86400000).toISOString(),html_url:'#',head_branch:'main'}
];
const fmt = (v) => v ? new Date(v).toLocaleString() : '—';

function App(){
  const [tab,setTab]=useState('Overview');
  const [cases,setCases]=useState([]);
  const [testCaseSource,setTestCaseSource]=useState('Waiting for the latest GitHub Actions report.');
  const [latestTestRun,setLatestTestRun]=useState(null);
  const [selected,setSelected]=useState(['TC-001','TC-002','TC-003']);
  const [runs,setRuns]=useState(initialRuns);
  const [config,setConfig]=useState({owner:'',repo:'',workflowId:'api-tests.yml',ref:'main',token:''});
  const [connected,setConnected]=useState(false);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [filter,setFilter]=useState('');
  const [feature,setFeature]=useState('full-suite');
  const [environment,setEnvironment]=useState('tst');
  const [apiBaseUrl,setApiBaseUrl]=useState('https://dummyjson.com');
  const [artifacts,setArtifacts]=useState([]);
  const [lastRun,setLastRun]=useState(null);
  const [pollingRunId,setPollingRunId]=useState(null);
  const [liveRun,setLiveRun]=useState(null);
  const [dispatchPending,setDispatchPending]=useState(false);
  const [selectedRunId,setSelectedRunId]=useState(null);
  const [reportSummary,setReportSummary]=useState(null);
  const [runLogs,setRunLogs]=useState([]);
  const [logStatus,setLogStatus]=useState('Waiting for a workflow run.');
  const [showToken,setShowToken]=useState(false);

  const request=async(path,options={})=>{const r=await fetch('/api'+path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});const d=await r.json();if(!r.ok)throw new Error(d.error||'Request failed');return d;};
  useEffect(()=>{request('/config').then(c=>setConfig(p=>({...p,...c,token:''}))).catch(()=>{});},[]);
  const loadTestCases=async(silent=false)=>{
    try{
      const data=await request('/test-cases');
      setCases(data.cases||[]);
      setLatestTestRun(data.run||null);
      setTestCaseSource(data.source||'GitHub Actions report');
      if(!silent&&data.cases?.length)setNotice(`Loaded ${data.cases.length} test cases from GitHub Actions.`);
    }catch(e){
      setTestCaseSource('Unable to load test cases from GitHub Actions.');
      if(!silent)setNotice(e.message);
    }
  };
  const refresh=async(silent=false)=>{if(!silent)setBusy(true);try{const data=await request('/runs');setRuns(data);setConnected(true);await loadTestCases(true);if(!silent)setNotice(`Loaded ${data.length} workflow runs from GitHub.`);}catch(e){if(!silent)setNotice(e.message);}finally{if(!silent)setBusy(false);}};
  useEffect(()=>{if(!connected)return;const interval=setInterval(()=>refresh(true),15000);return()=>clearInterval(interval);},[connected]);
  const connect=async()=>{setBusy(true);try{await request('/config',{method:'POST',body:JSON.stringify(config)});const d=await request('/connection');setConnected(true);setNotice(`Connected to ${d.fullName}.`);const w=await request('/workflows');if(w.length&&!w.some(x=>String(x.id)===String(config.workflowId)||x.path===config.workflowId)){setNotice(`Connected to ${d.fullName}. Check the workflow filename/ID; it was not found in the workflow list.`);}await refresh();await loadTestCases();}catch(e){setConnected(false);setNotice(e.message);}finally{setBusy(false);}};
  const loadArtifacts=async(id)=>{
    setSelectedRunId(id);
    try{
      const a=await request(`/artifacts/${id}`);
      setArtifacts(a);
      const summary=await request(`/artifacts/${id}/summary`).catch(()=>null);
      setReportSummary(summary);
      if(summary?.tests?.length){
        setCases(summary.tests.map((test,index)=>({
          id:`${test.artifact}-${index}`,
          name:test.name||`Test ${index+1}`,
          area:test.artifact||'API',
          tags:'@github-actions',
          status:test.status==='passed'?'Passed':test.status==='failed'?'Failed':'Skipped',
          duration:test.duration?`${(test.duration/1000).toFixed(1)}s`:'—'
        })));
        setTestCaseSource(`GitHub Actions run ${id}`);
      }
      setNotice(`${a.length} artifact(s) found for run ${id}.`);
    }catch(e){setNotice(e.message);}
  };

  const loadRunLogs=async(id)=>{
    if(!id)return;
    setLogStatus('Refreshing live GitHub Actions jobs...');
    try{
      const data=await request(`/runs/${id}/logs`);
      setRunLogs(data.jobs||[]);
      setLogStatus(data.textLogs||((data.jobs||[]).length?'Live job and step status':'No logs available yet.'));
    }catch(e){
      setLogStatus(e.message);
    }
  };
  const runTests=async()=>{
    setBusy(true);
    setPollingRunId(null);
    setDispatchPending(true);
    setLiveRun({
      name:feature==='full-suite'?'Full suite':feature,
      status:'queued',
      conclusion:null,
      head_branch:config.ref,
      created_at:new Date().toISOString()
    });
    setReportSummary(null);
    const dispatchedAt=Date.now()-10000;
    try{
      await request('/config',{method:'POST',body:JSON.stringify(config)});
      const d=await request('/run',{method:'POST',body:JSON.stringify({workflowId:config.workflowId,ref:config.ref,feature,environment,api_base_url:apiBaseUrl})});
      setNotice(d.message);
      setLastRun(new Date().toISOString());
      const deadline=Date.now()+20*60*1000;
      const poll=async()=>{
        if(Date.now()>deadline){
          setNotice('Workflow dispatched, but it did not finish within 20 minutes. Refresh Reports for status.');
          setPollingRunId(null);
          setDispatchPending(false);
          return;
        }
        try{
          const data=await request('/runs');
          setRuns(data);
          const candidate=data
            .filter(r=>String(r.path||'').endsWith(config.workflowId)&&new Date(r.created_at).getTime()>=dispatchedAt)
            .sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0]
            || data.find(r=>new Date(r.created_at).getTime()>=dispatchedAt);
          if(candidate){
            setPollingRunId(candidate.id);
            setLiveRun(candidate);
            setSelectedRunId(candidate.id);
            await loadRunLogs(candidate.id);
            if(candidate.status==='completed'){
              setPollingRunId(null);
              setDispatchPending(false);
              await loadArtifacts(candidate.id);
              setNotice(`Workflow ${candidate.conclusion==='success'?'passed':'failed'}: reports are ready.`);
              return;
            }
          }
        }catch(e){setNotice(e.message);}
        setTimeout(poll,5000);
      };
      setTimeout(poll,3000);
    }catch(e){
      setDispatchPending(false);
      setPollingRunId(null);
      setLiveRun(null);
      setNotice(e.message);
    }finally{setBusy(false);}
  };
  const visible=useMemo(()=>cases.filter(c=>(c.name+' '+c.area+' '+c.tags).toLowerCase().includes(filter.toLowerCase())),[cases,filter]);
  const passed=runs.filter(r=>r.conclusion==='success').length, failed=runs.filter(r=>r.conclusion==='failure').length;
  const toggle=(id)=>setSelected(s=>s.includes(id)?s.filter(x=>x!==id):[...s,id]);
  const nav=[['Overview',LayoutDashboard],['Test cases',TestTube2],['Run tests',Play],['Reports',BarChart3],['GitHub configuration',Settings]];
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><div className="brand-icon"><Activity size={21}/></div><div><b>TestPilot</b><small>PLAYWRIGHT CONTROL</small></div></div>
      <div className="workspace"><span className="dot"/> Automation workspace <span className="chev">⌄</span></div>
      <div className="nav-label">WORKSPACE</div>{nav.map(([n,I])=><button key={n} className={`nav-item ${tab===n?'active':''}`} onClick={()=>setTab(n)}><I size={18}/>{n}{n==='GitHub configuration'&&<span className="nav-pill">SETUP</span>}</button>)}
      <div className="sidebar-bottom"><div className="secure"><ShieldCheck size={17}/><div><b>Secure connection</b><small>Token stays on local API server</small></div></div><div className="profile"><div className="avatar">QA</div><div><b>QA Workspace</b><small>Local environment</small></div></div></div>
    </aside>
    <main className="main"><header className="topbar"><div className="crumb">Workspace <span>/</span> <b>{tab}</b></div><div className="top-actions"><span className={`connection ${connected?'online':''}`}><i/>{connected?'GitHub connected':'Not connected'}</span><button className="icon-btn" onClick={refresh} title="Refresh GitHub runs"><RefreshCw size={17}/></button></div></header>
      <div className="content">
        {notice&&<div className="notice"><span>{notice}</span><button onClick={()=>setNotice('')}><XCircle size={16}/></button></div>}
        {tab==='Overview'&&<><div className="page-heading"><div><div className="eyebrow">TEST AUTOMATION / OVERVIEW</div><h1>Quality overview</h1><p>Monitor your Playwright suite and GitHub Actions execution health.</p></div><button className="primary" onClick={()=>setTab('Run tests')}><Play size={16}/> Run tests</button></div>
          <div className="stat-grid"><Stat label="Workflow runs" value={runs.length} note="Latest 20 from GitHub" icon={Activity}/><Stat label="Successful runs" value={passed} note="Conclusion: success" icon={CheckCircle2} green/><Stat label="Failed runs" value={failed} note="Conclusion: failure" icon={XCircle} red/><Stat label="Test cases in catalog" value={cases.length} note="From completed run reports" icon={TestTube2}/></div>
          <div className="two-col"><section className="panel"><div className="panel-head"><div><h3>Execution trend</h3><p>Illustrative weekly sample data</p></div><span className="subtle-chip">Last 7 days</span></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} barGap={5}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f4"/><XAxis dataKey="day" axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="passed" fill="#4f8bff" radius={[4,4,0,0]}/><Bar dataKey="failed" fill="#f16b72" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div><div className="legend"><span><i className="blue"/> Passed</span><span><i className="pink"/> Failed</span><small>Replace with parsed run data when report ingestion is added.</small></div></section>
          <section className="panel"><div className="panel-head"><div><h3>Latest GitHub runs</h3><p>Live workflow status</p></div><button className="text-btn" onClick={refresh}>Refresh <RefreshCw size={13}/></button></div><div className="run-list">{runs.slice(0,5).map(r=><div className="run-row" key={r.id}><div className={`run-icon ${r.conclusion==='success'?'ok':r.conclusion==='failure'?'bad':'wait'}`}>{r.conclusion==='success'?<CheckCircle2 size={17}/>:r.conclusion==='failure'?<XCircle size={17}/>:<Clock3 size={17}/>}</div><div className="run-info"><b>{r.name||'GitHub Actions run'}</b><small>#{r.run_number||r.id} · {r.head_branch||'—'} · {fmt(r.created_at)}</small></div><span className={`status ${r.conclusion||r.status}`}>{r.conclusion||r.status}</span><button className="dots" onClick={()=>loadArtifacts(r.id)}>···</button></div>)}{!runs.length&&<Empty text="No workflow runs found. Configure GitHub to get started."/>}</div></section></div>
          <section className="panel table-panel"><div className="panel-head"><div><h3>Test suite snapshot</h3><p>{testCaseSource}</p></div><button className="text-btn" onClick={()=>setTab('Test cases')}>View all <span>→</span></button></div><CaseTable cases={cases.slice(0,4)}/></section>
        </>}
        {tab==='Test cases'&&<><div className="page-heading"><div><div className="eyebrow">TEST MANAGEMENT</div><h1>Test cases</h1><p>Real test scenarios loaded from the latest GitHub Actions report artifact.</p></div><button className="primary" onClick={()=>setTab('Run tests')}><Play size={16}/> Run tests</button></div><div className="panel"><div className="toolbar"><input placeholder="Search test cases, area or tags..." value={filter} onChange={e=>setFilter(e.target.value)}/><span className="muted">{visible.length} test cases</span><button className="small-btn" onClick={()=>loadTestCases()}><RefreshCw size={12}/> Refresh from GitHub</button></div>{latestTestRun&&<p className="field-hint">Latest run #{latestTestRun.run_number||latestTestRun.id} · {latestTestRun.conclusion||latestTestRun.status||'completed'} · {fmt(latestTestRun.created_at)}</p>}<CaseTable cases={visible} selectable selected={selected} toggle={toggle}/></div><p className="helper"><CircleHelp size={15}/> {testCaseSource}</p></>}
        {tab==='Run tests'&&<><div className="page-heading"><div><div className="eyebrow">EXECUTION CENTER</div><h1>Run API tests</h1><p>Select a feature and environment, then dispatch the GitHub Actions workflow.</p></div><span className="subtle-chip"><Cloud size={14}/> GitHub Actions</span></div><div className="run-layout"><section className="panel run-form"><h3>Execution settings</h3><p className="panel-sub">These values are sent as workflow_dispatch inputs.</p><label>Git reference / branch<input value={config.ref} onChange={e=>setConfig({...config,ref:e.target.value})} placeholder="main"/></label><label>Feature<select value={feature} onChange={e=>setFeature(e.target.value)}><option value="full-suite">Full suite</option><option value="get-product">GET product</option><option value="post-product">POST product</option><option value="put-product">PUT product</option><option value="patch-product">PATCH product</option><option value="delete-product">DELETE product</option></select></label><label>Environment<select value={environment} onChange={e=>setEnvironment(e.target.value)}><option value="dev">dev</option><option value="tst">tst</option><option value="uat">uat</option><option value="no-env">no-env</option></select></label><label>API base URL<input value={apiBaseUrl} onChange={e=>setApiBaseUrl(e.target.value)} placeholder="https://dummyjson.com"/></label><label>Workflow file / ID<input value={config.workflowId} onChange={e=>setConfig({...config,workflowId:e.target.value})}/></label><div className="run-summary"><b>Run summary</b><div><span>Repository</span><strong>{config.owner&&config.repo?`${config.owner}/${config.repo}`:'Not configured'}</strong></div><div><span>Feature</span><strong>{feature}</strong></div><div><span>Environment</span><strong>{environment}</strong></div></div><button className="primary full" onClick={runTests} disabled={busy||!connected||dispatchPending||Boolean(pollingRunId)}>{busy?'Working…':dispatchPending?'Dispatching / polling…':<><Play size={16}/> Dispatch workflow</>}</button>{!connected&&<small className="warning">Connect GitHub in the configuration tab before running.</small>}</section><section className="panel"><div className="panel-head"><div><h3>Live run status</h3><p>{dispatchPending?(pollingRunId?'Polling GitHub Actions':'Dispatch accepted — waiting for GitHub to create the run'):'No run currently in progress'}</p></div>{liveRun&&<span className={`status ${liveRun.conclusion||liveRun.status}`}>{liveRun.conclusion||liveRun.status}</span>}</div>{liveRun?<div className="run-summary"><b>{liveRun.name||'GitHub Actions run'} {liveRun.run_number?`#${liveRun.run_number}`:''}</b><div><span>Branch</span><strong>{liveRun.head_branch||'—'}</strong></div><div><span>Started</span><strong>{fmt(liveRun.created_at)}</strong></div><div><span>Status</span><strong>{liveRun.status}{liveRun.conclusion?` · ${liveRun.conclusion}`:''}</strong></div>{liveRun.html_url&&<a className="small-btn link" href={liveRun.html_url} target="_blank" rel="noreferrer">Open in GitHub ↗</a>}</div>:<div className="callout"><CircleHelp size={17}/><span>The workflow receives feature, environment, and api_base_url directly.</span></div>}{runLogs.length>0&&<div className="live-log-mini">{runLogs.map(job=><div className="log-job" key={job.id}><div className="log-job-head"><div><b>{job.name}</b><small>{job.runner_name||'GitHub runner'} · {job.status}</small></div><span className={`status ${job.conclusion||job.status}`}>{job.conclusion||job.status}</span></div>{job.steps.map(step=><div className="log-step" key={step.number}><span className={`log-dot ${step.conclusion||step.status}`}/><span>{step.number}. {step.name}</span><b className={step.conclusion||step.status}>{step.conclusion||step.status}</b></div>)}</div>)}</div>}</section></div></>}
        {tab==='Reports'&&<><div className="page-heading"><div><div className="eyebrow">ANALYTICS</div><h1>Reports</h1><p>Live workflow outcomes, parsed report summaries, and downloadable artifacts.</p></div><button className="secondary" onClick={()=>refresh()}><RefreshCw size={15}/> Refresh runs</button></div><div className="stat-grid"><Stat label="Runs loaded" value={runs.length} icon={Activity}/><Stat label="Successful" value={passed} icon={CheckCircle2} green/><Stat label="Failed" value={failed} icon={XCircle} red/><Stat label="Artifacts loaded" value={artifacts.length} icon={BarChart3}/></div>{reportSummary&&<><div className="stat-grid"><Stat label="Tests total" value={reportSummary.total} icon={TestTube2}/><Stat label="Passed" value={reportSummary.passed} icon={CheckCircle2} green/><Stat label="Failed" value={reportSummary.failed} icon={XCircle} red/><Stat label="Skipped" value={reportSummary.skipped} icon={Clock3}/></div>{reportSummary.tests?.length>0&&<section className="panel"><div className="panel-head"><div><h3>Latest test details</h3><p>Parsed from supported JSON files in downloaded artifacts</p></div></div><div className="table-scroll"><table><thead><tr><th>TEST</th><th>STATUS</th><th>ARTIFACT</th></tr></thead><tbody>{reportSummary.tests.slice(0,50).map((test,index)=><tr key={`${test.name}-${index}`}><td><b>{test.name}</b></td><td><span className={`status ${test.status}`}>{test.status}</span></td><td>{test.artifact}</td></tr>)}</tbody></table></div></section>}</>}<section className="panel"><div className="panel-head"><div><h3>GitHub workflow history</h3><p>Select an execution to inspect reports or live logs.</p></div></div><div className="run-list">{runs.map(r=><div className="run-row" key={r.id}><div className={`run-icon ${r.conclusion==='success'?'ok':r.conclusion==='failure'?'bad':'wait'}`}><Activity size={17}/></div><div className="run-info"><b>{r.name||'Workflow'} · #{r.run_number||r.id}</b><small>{fmt(r.created_at)} · {r.head_branch}</small></div><span className={`status ${r.conclusion||r.status}`}>{r.conclusion||r.status}</span><button className="small-btn" onClick={()=>loadArtifacts(r.id)}>Reports</button><button className="small-btn" onClick={()=>loadRunLogs(r.id)}>Logs</button>{r.html_url&&r.html_url!=='#'&&<a className="small-btn link" href={r.html_url} target="_blank" rel="noreferrer">Open run ↗</a>}</div>)}</div></section><section className="panel log-panel"><div className="panel-head"><div><h3>Live run logs</h3><p>{logStatus}</p></div><button className="small-btn" disabled={!selectedRunId} onClick={()=>loadRunLogs(selectedRunId)}>Refresh logs</button></div>{runLogs.length?runLogs.map(job=><div className="log-job" key={job.id}><div className="log-job-head"><div><b>{job.name}</b><small>{job.runner_name||'GitHub runner'} · {job.status}</small></div><span className={`status ${job.conclusion||job.status}`}>{job.conclusion||job.status}</span></div>{job.steps.map(step=><div className="log-step" key={step.number}><span className={`log-dot ${step.conclusion||step.status}`}/><span>{step.number}. {step.name}</span><b className={step.conclusion||step.status}>{step.conclusion||step.status}</b></div>)}</div>):<Empty text="Select Logs or dispatch a workflow to see live jobs and steps."/>}</section><section className="panel artifact-panel"><div className="panel-head"><div><h3>Run artifacts</h3><p>Artifacts are downloaded through the local API using the configured PAT.</p></div></div>{artifacts.length?artifacts.map(a=><div className="artifact" key={a.id}><div><b>{a.name}</b><small>{a.size_in_bytes?`${(a.size_in_bytes/1024/1024).toFixed(2)} MB`:''} · {a.expired?'Expired':'Available'}</small></div>{a.expired?<span className="status completed">expired</span>:<a className="small-btn link" href={`/api/artifacts/${selectedRunId||liveRun?.id||runs[0]?.id}/${a.id}/download`} download>Download ZIP</a>}</div>):<Empty text="Choose Reports on a workflow run to inspect uploaded report files."/>}</section></>}
        {tab==='GitHub configuration'&&<><div className="page-heading"><div><div className="eyebrow">INTEGRATIONS</div><h1>GitHub configuration</h1><p>Connect your repository and configure the workflow used to run tests.</p></div><span className={`connection ${connected?'online':''}`}><i/>{connected?'Connected':'Awaiting setup'}</span></div><div className="config-layout"><section className="panel config-panel"><div className="config-title"><div className="github-mark"><Github size={22}/></div><div><h3>GitHub repository</h3><p>Personal access token and repository details</p></div></div><label>GitHub personal access token<div className="token-wrap"><input type={showToken?'text':'password'} value={config.token} onChange={e=>setConfig({...config,token:e.target.value})} placeholder={config.tokenConfigured?'Token configured — enter new token to replace':'github_pat_…'}/><button onClick={()=>setShowToken(!showToken)}>{showToken?'Hide':'Show'}</button></div></label><small className="field-hint">Use a fine-grained token with repository access and Actions: Read and write. The token is held in the local Node server memory only and is lost when the server restarts. Do not commit it.</small><div className="form-grid"><label>Repository owner<input value={config.owner} onChange={e=>setConfig({...config,owner:e.target.value})} placeholder="your-github-username"/></label><label>Repository name<input value={config.repo} onChange={e=>setConfig({...config,repo:e.target.value})} placeholder="PlaywrightPOC"/></label><label>Workflow file name or ID<input value={config.workflowId} onChange={e=>setConfig({...config,workflowId:e.target.value})} placeholder="api-tests.yml"/></label><label>Default branch / ref<input value={config.ref} onChange={e=>setConfig({...config,ref:e.target.value})} placeholder="master"/></label></div><button className="primary" onClick={connect} disabled={busy}>{busy?'Connecting…':<><Github size={16}/> Save & test connection</>}</button></section><section className="panel"><h3>Workflow requirements</h3><p className="panel-sub">Your GitHub Actions workflow must support manual dispatch and these inputs.</p><div className="check-line"><CheckCircle2 size={17}/><span><b>workflow_dispatch</b><small>Enable manual runs from the UI.</small></span></div><div className="check-line"><CheckCircle2 size={17}/><span><b>feature input</b><small>full-suite or an API feature profile.</small></span></div><div className="check-line"><CheckCircle2 size={17}/><span><b>environment input</b><small>dev, tst, uat, or no-env.</small></span></div><div className="check-line"><CheckCircle2 size={17}/><span><b>api_base_url input</b><small>Defaults to https://dummyjson.com.</small></span></div><div className="check-line"><CheckCircle2 size={17}/><span><b>Upload report artifacts</b><small>Upload reports/ and allure-results/ after execution.</small></span></div><div className="callout"><ShieldCheck size={17}/><span>Production note: use authenticated users, HTTPS, encrypted secret storage and per-user access controls before deployment.</span></div></section></div><section className="panel workflow-snippet"><div className="panel-head"><div><h3>Workflow input contract</h3><p>Dispatch payload generated by this dashboard.</p></div></div><pre>{`workflow_dispatch:\n  inputs:\n    feature: full-suite\n    environment: tst\n    api_base_url: https://dummyjson.com\nref: master`}</pre></section></>}
      </div>
    </main>
  </div>;
}
function Stat({label,value,note,icon:Icon,green,red}){return <div className="stat-card"><div className={`stat-icon ${green?'green':red?'red':''}`}><Icon size={19}/></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note||'From available workflow data'}</div></div>}
function CaseTable({cases,selectable,selected=[],toggle}){return <div className="table-scroll"><table><thead><tr>{selectable&&<th></th>}<th>TEST CASE</th><th>AREA</th><th>TAGS</th><th>STATUS</th><th>DURATION</th></tr></thead><tbody>{cases.map(c=><tr key={c.id}>{selectable&&<td><input type="checkbox" checked={selected.includes(c.id)} onChange={()=>toggle(c.id)}/></td>}<td><b>{c.name}</b><small>{c.id}</small></td><td>{c.area}</td><td><span className="tag">{c.tags}</span></td><td><span className={`status ${c.status.toLowerCase()}`}>{c.status}</span></td><td>{c.duration}</td></tr>)}</tbody></table>{!cases.length&&<Empty text="No matching test cases."/>}</div>}
function Empty({text}){return <div className="empty">{text}</div>}
export default App;