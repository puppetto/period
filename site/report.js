import results from './measurements.json'
const {data,sizes,schedules,dst} = results
const byId=id=>document.getElementById(id)
const mode=byId('mode'), pick=byId('case')
const labels={minute:'Every minute',quarter:'Every 15 minutes',hour:'Hourly',office:'Office hours',night:'Daily at 02:30',weekday:'Weekdays at 09:00',month:'Monthly',year:'Yearly',version:'Version'}
const headings={minute:'1 min',quarter:'15 min',hour:'Hourly',office:'Office',night:'Daily',weekday:'Weekdays',month:'Monthly',year:'Yearly',version:'Version'}
const copy={
 next:'Parse once and find 32 consecutive timestamps in UTC. Times are per occurrence.',
 named:'The same schedules run in America/New_York. Times are per occurrence.',
 first:'Submit the same schedule repeatedly and find its first run. Normal caches are warm. Compact reuses a validated plan.',
 compile:'Reparse the expression and find one run on every iteration. The compiled-plan cache is bypassed. UTC zone data is warm.',
 due:'Period’s due check at 1,440 successive minute boundaries. Times are per check and exclude launching commands.',
 cli:'A new process for every request. Each preview includes argument handling, calendar calculation, JSON output and process exit.'
}
function fmt(x){return Number(x.toPrecision(3)).toLocaleString('en-US',{maximumSignificantDigits:3})}
function update(reset){
 const m=mode.value, isCli=m==='cli', unit=isCli?'ms':m==='due'?'ns':'µs', scale=isCli?1e6:m==='due'?1:1000
 const keys=isCli?['version','minute','quarter','weekday','year']:Object.keys(labels).slice(0,-1)
 if(reset){
  const old=pick.value||'quarter'
  pick.replaceChildren(...keys.map(k=>new Option(labels[k]+(isCli&&k!=='version'?' × '+(k==='minute'?1:32):''),k)))
  pick.value=keys.includes(old)?old:'quarter'
 }
 const key=pick.value
 byId('formula').textContent=key==='version'?'period --version':schedules[key]
 byId('caption').textContent=copy[m]
 const rows=data.filter(r=>r.mode===m)
 const current=rows.filter(r=>r.case===key).sort((a,b)=>a.median_ns-b.median_ns)
 const lo=Math.floor(Math.log10(Math.min(...current.map(r=>r.q1_ns/scale))))
 const hi=Math.ceil(Math.log10(Math.max(...current.map(r=>r.q3_ns/scale))))
 const pos=x=>100*(Math.log10(x/scale)-lo)/(hi-lo)
 const ticks=Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(n=>innerWidth>=680||hi-lo<4||(n-lo)%2===0)
 const axis=ticks.map(n=>`<span class="tick" style="left:${pos(10**n*scale)}%">${fmt(10**n)}</span>`).join('')
 const guides=ticks.map(n=>`<span class="rule" style="left:${pos(10**n*scale)}%"></span>`).join('')
 const tone=e=>e.startsWith('Period')?'period':''
 byId('chart').innerHTML=current.map(r=>`<div class="row ${tone(r.engine)}"><span>${r.engine}</span><div class="track" title="Middle 50% from ${fmt(r.q1_ns/scale)} to ${fmt(r.q3_ns/scale)} ${unit}"><div class="grid"></div>${guides}<span class="spread" style="left:${pos(r.q1_ns)}%;width:${pos(r.q3_ns)-pos(r.q1_ns)}%"></span><span class="dot" style="left:${pos(r.median_ns)}%"></span></div><span class="num">${fmt(r.median_ns/scale)} ${unit}</span></div>`).join('')+`<div class="row axis"><span>Time in ${unit}</span><div class="track">${axis}</div><span class="num">Median</span></div>`
 byId('matrix-title').textContent=mode.selectedOptions[0].text+' · '+unit
 const best=Object.fromEntries(keys.map(k=>[k,Math.min(...rows.filter(r=>r.case===k).map(r=>r.median_ns))]))
 byId('matrix').innerHTML='<thead><tr><th>Engine</th>'+keys.map(k=>'<th>'+headings[k]+'</th>').join('')+'</tr></thead><tbody>'+current.map(({engine:e})=>'<tr class="'+tone(e)+'"><td>'+e+'</td>'+keys.map(k=>{
  const v=rows.find(r=>r.case===k&&r.engine===e).median_ns
  return '<td class="'+(best[k]===v?'winner':'')+'">'+fmt(v/scale)+'</td>'
 }).join('')+'</tr>').join('')+'</tbody>'
 byId('foot').textContent=isCli?'One result for the minute schedule and 32 for each other preview. Shading marks the lowest median in each column.':'Office hours run every 15 minutes from 09:00 through 17:45 on weekdays. The shaded cells have the lowest median in each column.'
}
byId('dst').innerHTML=dst.map(r=>'<tr><td>'+r.join('</td><td>')+'</td></tr>').join('')
const op=byId('operation'), workload=byId('workload')
const compact='Period compact',portable='Period portable',before='Compact 0.2.0'
const ns=(m,k,e,n)=> (n?sizes:data).find(r=>r.mode===m&&r.case===k&&r.engine===e&&(!n||r.size===n)).median_ns
const ms=(m,k,e,n)=>fmt(ns(m,k,e,n)/1e6)
const spans=data.filter(r=>['next','named'].includes(r.mode)&&r.engine===compact)
const wins=spans.filter(r=>data.every(x=>x.mode!==r.mode||x.case!==r.case||x.median_ns>=r.median_ns)).length
byId('overview').textContent=`The 94,888-byte Mac build led ${wins} of 16 next-run tests across UTC and New York. For an annual schedule in UTC, it took ${fmt(ns('next','year',compact))} ns per date, compared with ${fmt(ns('next','year',portable))} ns for portable. Starting a new process still favors portable.`
byId('launch').textContent=`For 32 annual dates, compact went from ${ms('cli','year',before)} ms to ${ms('cli','year',compact)} ms. Portable took ${ms('cli','year',portable)} ms. A fresh invocation includes startup, option handling, JSON output and exit.`
byId('scale-lead').textContent=`Listing 10,000 jobs with different schedules took ${ms('list','distinct',compact,10000)} ms in compact and ${ms('list','distinct',portable,10000)} ms in portable. For validation alone, portable took ${ms('check','distinct',portable,10000)} ms against compact’s ${ms('check','distinct',compact,10000)} ms.`
function scaleTable(){
 const m=op.value, preview=m==='preview', memory=['sweep','scan'].includes(m)
 const kinds=preview?{quarter:'Every 15 minutes',monthly:'First of each month'}:{distinct:'Different schedules',mixed:'Eight schedules repeated'}
 if(!Object.hasOwn(kinds,workload.value))workload.replaceChildren(...Object.entries(kinds).map(([k,label])=>new Option(label,k)))
 const k=workload.value
 const engines=memory?[compact,portable]:[compact,portable,before]
 const counts=preview?[1,32,1000]:[10,100,1000,10000]
 const divisor=memory?1000:1e6
 const hint={scan:'Test each precompiled job at a UTC minute boundary.',sweep:'Find one timestamp for each precompiled job after the same UTC start.',check:'Launch Period and validate the full JSON document.',list:'Launch Period and list all idle jobs with their next runs as JSON.',preview:'Launch Period and preview the specified number of occurrences as JSON.'}
 byId('size-caption').textContent=hint[m]+' Times in '+(memory?'microseconds.':'milliseconds.')
 byId('size-table').innerHTML='<thead><tr><th>Build</th>'+counts.map(n=>'<th>'+n.toLocaleString('en-US')+(preview?(n===1?' date':' dates'):' jobs')+'</th>').join('')+'</tr></thead><tbody>'+engines.map(e=>'<tr class="'+(e===compact?'period':'')+'"><td>'+e+'</td>'+counts.map(n=>{
   const val=ns(m,k,e,n), best=Math.min(...engines.map(a=>ns(m,k,a,n)))
   return '<td class="'+(val===best?'winner':'')+'">'+fmt(val/divisor)+'</td>'
 }).join('')+'</tr>').join('')+'</tbody>'
}
op.onchange=workload.onchange=scaleTable
scaleTable()
mode.onchange=()=>update(true)
pick.onchange=()=>update(false)
update(true)
