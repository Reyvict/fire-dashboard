'use strict';
(()=>{
const day=s=>Date.parse(s+'T00:00:00Z')/86400000;
const euro=v=>v==null?'—':v.toLocaleString('pt-BR',{style:'currency',currency:'EUR'});
const pct=v=>v==null?'—':v.toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:2,minimumFractionDigits:2});
const br=s=>s.split('-').reverse().join('/');
const scopes={all:'Core FIRE',etfs:'ETFs',pension:'Pensões',cash:'Ações Revolut'};
const keys=['etfs','pension','cash'];
const cents=x=>Math.round(x*100)/100;
const total=(row,k)=>k==='all'?cents(row.cash+row.pension+row.etfs):row[k];
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(day(s))&&new Date(day(s)*86400000).toISOString().slice(0,10)===s;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Dublin'}).format(new Date());
function validate(l){
 const money=x=>Number.isFinite(x)&&Math.abs(x)<1e10&&cents(x)===x;
 if(!l||l.version!==1||!Array.isArray(l.flows)||!Array.isArray(l.balances)||!Array.isArray(l.checks))throw Error('Formato inválido');
 for(const r of [...l.flows,...l.balances,...l.checks])if(!validDate(r.date)||r.date>today())throw Error('Data inválida ou futura');
 for(const r of l.flows)if(!keys.includes(r.key)||!money(r.amount)||!r.amount)throw Error('Movimentação inválida');
 for(const r of l.balances)if(!keys.every(k=>money(r[k])&&r[k]>=0))throw Error('Saldo inválido');
 if(new Set(l.balances.map(x=>x.date)).size!==l.balances.length)throw Error('Saldo duplicado');
 for(const r of l.checks)if(!validDate(r.start)||r.start>=r.date)throw Error('Intervalo inválido');
 return l;
}
// Money-weighted annual rate. Avoid ambiguous roots for nonconventional flows.
function xirr(a,b,flows){
 const amounts=new Map([[a.date,-a.v]]);
 for(const f of flows)amounts.set(f.date,(amounts.get(f.date)||0)-f.amount);
 amounts.set(b.date,(amounts.get(b.date)||0)+b.v);
 const series=[...amounts].sort().filter(x=>x[1]!==0);
 if(series.length<2||series[0][1]>=0||series.at(-1)[1]<=0||day(b.date)-day(series[0][0])<365)return null;
 let pos=false;
 for(const [,v] of series){if(v>0)pos=true;else if(pos)return null}
 const npv=r=>series.reduce((s,[date,v])=>s+v*Math.exp(-r*(day(date)-day(series[0][0]))/365),0);
 let lo=-12,hi=12;
 if(!(npv(lo)>0&&npv(hi)<0))return null;
 for(let i=0;i<90;i++){const m=(lo+hi)/2;if(npv(m)>0)lo=m;else hi=m}
 return Math.expm1((lo+hi)/2);
}
function measure(l,a,b,k){
 const start=total(a,k),end=total(b,k),change=cents(end-start);
 const fs=l.flows.filter(f=>f.date>a.date&&f.date<=b.date&&(k==='all'||f.key===k));
 let through=a.date;
 for(const c of [...l.checks].sort((x,y)=>x.start.localeCompare(y.start)))if(c.start<=through&&c.date>through)through=c.date;
 const confirmed=through>=b.date&&a.date<b.date;
 const net=cents(fs.reduce((v,f)=>v+f.amount,0));
 const base=start+fs.reduce((v,f)=>v+f.amount*(day(b.date)-day(f.date))/(day(b.date)-day(a.date)),0);
 const gain=cents(change-net);
 return {start,end,change,confirmed,net:confirmed?net:null,gain:confirmed?gain:null,rate:confirmed&&base>0?gain/base:null,irr:confirmed?xirr({date:a.date,v:start},{date:b.date,v:end},fs):null};
}
if(typeof window==='undefined'){module.exports={measure,validate,xirr};return}
window.launchPerformance=d=>{
 const snap=d.performance_degiro;
 const cost=snap&&validDate(snap.date)&&snap.date>='2026-12-30'&&Number.isFinite(snap.cost)&&snap.cost>0&&Number.isFinite(snap.value)&&snap.value>=0&&Number.isInteger(snap.count)&&snap.count>0?snap:{date:'2026-12-30',cost:136821.68,value:178906.98,count:13};
 const profit=cents(cost.value-cost.cost);
 const root=document.getElementById('performancePanel'),$=id=>root.querySelector('#'+id);
 const storage='fire.performance.v1';
 let l={version:1,flows:[],balances:[],checks:[]},warning='';
 try{const saved=localStorage.getItem(storage);if(saved)l=validate(JSON.parse(saved))}catch{warning='Não foi possível ler os dados locais. Verifique o backup antes de editar.'}
 const history=d.history.filter(r=>r.date.slice(0,10)>='2026-12-26'&&Number.isFinite(r.revolut_stocks??r.accessible_cash)&&Number.isFinite(r.etfs)&&Number.isFinite(r.pension)).map(r=>({date:r.date.slice(0,10),etfs:r.etfs,pension:r.pension,cash:r.revolut_stocks??r.accessible_cash}));
 let scope='all',mode='month',from='',to='',rows=[];
 const options=arr=>arr.map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
 const tile=(name,value,cls='')=>'<div><small>'+name+'</small><strong class="'+cls+'">'+value+'</strong></div>';
 const color=v=>v==null?'pending':v<0?'loss':'gain';
 const sign=v=>v>0?'+'+euro(v):euro(v);
 const number=(id,min='0')=>'<input type="number" step="0.01" min="'+min+'" id="'+id+'" required placeholder="0,00">';
 const dateInput=id=>'<input type="date" id="'+id+'" required max="'+today()+'">';
 root.innerHTML=`
 <section class="card">
 <h2>Investment Performance</h2>
 <div class="pfline"><label>Carteira<select id="scope">${options(Object.entries(scopes))}</select></label><label>Saldo inicial<select id="start"></select></label><label>Saldo final<select id="end"></select></label></div>
 <div id="metrics"></div>
 <div class="pfline"><button class="primary" id="add">Registrar movimentação</button><button id="review">Conferir período</button></div>
 <p id="feedback" role="status" class="pending"></p></section>
 <details class="card" id="editor"><summary>Movimentações e saldos locais</summary>
 <p>Dados salvos só neste navegador. Exporte um backup para trocar de aparelho ou antes de apagar dados do site.</p>
 <form id="movement"><div class="pfline"><label>Data${dateInput('when')}</label><label>Conta<select id="account">${options(keys.map(k=>[k,scopes[k]]))}</select></label><label>Tipo<select id="type"><option value="1">Aporte</option><option value="-1">Retirada</option></select></label><label>Valor em €${number('amount','0.01')}</label><button class="primary">Salvar</button></div></form>
 <p>Inclua também aportes do empregador. Ignore compras, vendas e dividendos reinvestidos dentro da conta. Entre contas FIRE, registre uma retirada e um aporte iguais na mesma data. Exclua os valores das crianças.</p>
 <div id="entries"></div>
 <details><summary>Adicionar saldo de fechamento</summary><p>Use os extratos de fim de mês. O saldo local prevalece sobre o do painel na mesma data. Para reconstruir desde o início, registre o saldo zero na véspera do primeiro aporte.</p>
 <form id="balance"><div class="pfline"><label>Data${dateInput('asof')}</label>${keys.map(k=>'<label>'+scopes[k]+' (€)'+number('b'+k)+'</label>').join('')}<button>Salvar saldo</button></div></form></details>
 <div class="pfline"><button id="backup">Exportar backup</button><label class="upload">Importar backup<input type="file" id="restore" accept=".json" hidden></label></div>
 </details>
 <section class="card"><div class="pfline"><h2 style="flex:1">Aportes e rendimentos</h2><select id="group" aria-label="Agrupamento"><option value="month">Mensal</option><option value="year">Anual</option></select></div>
 <div id="periods"></div></section>
 <section class="card"><h2>Capital e resultado estimado</h2>
 <small>29–30/12/2026 · Retrato histórico independente dos filtros · Inclui ações Revolut</small>
 <div class="pfgrid">${tile('Capital-base',euro(449841.00),'flow')}${tile('Diferença estimada',sign(223414.22),'gain')}${tile('Saldo analisado',euro(673255.22))}${tile('Parcela acima da base',pct(223414.22/673255.22))}</div>
 <div class="pfbar"><i style="width:66.82%"></i><b style="flex:1"></b></div>
 <div class="scroll"><table><thead><tr><th>Grupo</th><th>Capital-base</th><th>Diferença</th><th>Saldo</th></tr></thead><tbody>
 ${[['DEGIRO',136821.68,178906.98],['Trading 212 pessoal',25600.80,43298.24],['Revolut · ações',3675.39,5258],['Pensões (3 planos)',283743.13,445792]].map(([label,base,value])=>'<tr><td>'+label+'</td><td>'+euro(base)+'</td><td class="gain">'+sign(cents(value-base))+'</td><td>'+euro(value)+'</td></tr>').join('')}
 </tbody></table></div>
 <p>A base reúne aportes líquidos da Revolut, custos das posições abertas, contribuições e transferências para os planos. As transferências podem incluir ganhos anteriores. A diferença inclui outros ajustes dos planos e não equivale à rentabilidade histórica anualizada.</p>
 <details><summary>Critérios da reconstrução</summary><p>Trading 212 em 29/12, sem as carteiras de terceiros. O custo do fundo anterior foi mantido na substituição registrada a preço zero, com divisão proporcional da posição. DEGIRO e pensões consultadas em 30/12. Os saldos dos planos substituem a referência anterior apenas nesta análise. Revolut: saldo informado em euros menos depósitos líquidos de retiradas, convertidos pelo câmbio de cada operação até 29/12. A diferença inclui efeito cambial e pode excluir dinheiro residual da corretora. Não é o custo fiscal das ações.</p></details></section>
 <section class="card"><h2>Posições abertas · DEGIRO</h2><small>Finary · ${br(cost.date)} · ${cost.count} posições em euros, sem caixa</small>
 <div class="pfgrid">${tile('Custo de aquisição',euro(cost.cost),'flow')}${tile('Ganho em aberto',sign(profit),color(profit))}${tile('Valor das posições',euro(cost.value))}${tile('Sobre o custo',pct(profit/cost.cost))}</div>
 <div class="pfbar"><i style="width:${100*Math.min(cost.cost,cost.value)/Math.max(cost.cost,cost.value)}%"></i><b style="flex:1;background:var(--${profit<0?'red':'up'})"></b></div>
 <p>Retrato histórico independente dos filtros. O custo das posições atuais pode incluir reinvestimentos e não mede os aportes desde o início. A reconstrução acima usa os extratos das demais contas separadamente.</p></section>
 <details class="card"><summary>Como os cálculos funcionam</summary><p>O histórico comparável começa em 26/12/2026, quando a carteira passou a excluir os investimentos das crianças e incluir as ações da Revolut. A parcela pessoal da Trading 212 é estimada. Saldos anteriores exigem extratos corrigidos.</p>
 <p>Rendimento = saldo final − saldo inicial − aportes líquidos. O saldo inicial já inclui ganhos passados. Os fluxos são contabilizados após a data inicial até a data final, inclusive. Use saldos após as movimentações do dia. O plano de €4.300/mês é apenas uma projeção.</p>
 <p>A rentabilidade do período usa Dietz modificado, ponderando os fluxos pelos dias restantes. A XIRR anualizada usa as datas efetivas e só aparece com pelo menos 365 dias de capital investido e uma solução inequívoca. Traços indicam dados insuficientes ou cálculo indefinido.</p></details>`;
 function render(){
 const map=new Map([...history,...l.balances].map(r=>[r.date,r]));
 rows=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
 if(!map.has(from))from=rows[0].date;
 if(!map.has(to)||to<=from)to=rows.at(-1).date;
 if(from>=to)from=rows[0].date;
 for(const [id,list,val] of [['start',rows.slice(0,-1),from],['end',rows.filter(r=>r.date>from),to]]){
 $(id).innerHTML=options(list.map(r=>[r.date,br(r.date)+(l.balances.includes(r)?' • local':'')]));
 $(id).value=val;
 }
 const a=map.get(from),b=map.get(to),m=measure(l,a,b,scope);
 $('metrics').innerHTML='<div class="pfgrid">'+tile('Saldo inicial',euro(m.start))+tile('Saldo final',euro(m.end))+tile('Variação do saldo',sign(m.change))+tile('XIRR anualizada',pct(m.irr))+
 tile('Aportes líquidos',euro(m.net),'flow')+tile('Rendimento',sign(m.gain),color(m.gain))+tile('Retorno no período',pct(m.rate))+tile('Conferência',m.confirmed?'Conferido':'Pendente',m.confirmed?'gain':'pending')+'</div><p>'+(m.confirmed?'Fluxos conferidos localmente. O resultado inclui as oscilações dos saldos estimados.':'Registre os aportes e as retiradas das três contas ou confirme que não houve movimentações. Até lá, a variação do saldo permanece sem atribuição.')+'</p>';
 $('review').disabled=m.confirmed;
 $('review').textContent=m.confirmed?'Período conferido':'Conferir período';
 const list=rows.filter(r=>r.date>=from&&r.date<=to);
 const n=mode==='month'?7:4,groups=new Map();
 for(const r of list.slice(1))groups.set(r.date.slice(0,n),r);
 let prev=a;
 const data=[...groups.values()].map(r=>{
 const z=measure(l,prev,r,scope),endMonth=r.date.slice(0,7);
 const startDay=new Date((day(prev.date)+1)*86400000).toISOString().slice(0,10);
 const interval=br(startDay)+' – '+br(r.date);
 const label=startDay.slice(0,n)!==r.date.slice(0,n)?'Intervalo':mode==='year'?r.date.slice(0,4):endMonth.split('-').reverse().join('/');
 prev=r;return {...z,label,interval};
 });
 const max=Math.max(1,...data.flatMap(r=>[Math.abs(r.net),Math.abs(r.gain)]));
 function bar(v,c){const w=Math.abs(v)/max*50;return '<div class="pftrack"><i style="background:var(--'+c+');left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div>'}


 $('periods').innerHTML='<p><span class="flow">Aportes líquidos</span> · <span class="gain">Ganhos</span> · <span class="loss">Perdas</span></p>'+data.map(r=>'<div class="pfplot"><b>'+r.label+'</b><div>'+(r.confirmed?bar(r.net,'cool')+bar(r.gain,r.gain<0?'red':'up'):'<span class="pending">Δ '+sign(r.change)+' · sem atribuição</span>')+'</div></div>').join('')+
 '<div class="scroll"><table><thead><tr><th>Período</th><th>Aportes líq.</th><th>Rendimento</th><th>Retorno</th><th>Saldo final</th></tr></thead><tbody>'+data.map(r=>'<tr><td>'+r.interval+'</td><td class="flow">'+euro(r.net)+'</td><td class="'+color(r.gain)+'">'+sign(r.gain)+'</td><td>'+pct(r.rate)+'</td><td>'+euro(r.end)+'</td></tr>').join('')+'</tbody></table></div><p>Datas efetivas entre saldos disponíveis. Para separar meses ou anos, adicione o fechamento de cada período. Intervalos incompletos não são extrapolados.</p>';
 const groupsLocal=[['flows','Movimentações',r=>br(r.date)+' · '+scopes[r.key]+' · '+sign(r.amount)],['balances','Saldos locais',r=>br(r.date)+' · '+euro(total(r,'all'))],['checks','Períodos conferidos',r=>br(r.start)+' → '+br(r.date)]];
 $('entries').innerHTML=groupsLocal.map(([key,title,format])=>l[key].length?'<h3>'+title+'</h3>'+l[key].map((r,i)=>'<div class="pfline"><small style="flex:1">'+format(r)+'</small><button data-key="'+key+'" data-index="'+i+'">Excluir</button></div>').join(''):'').join('');
 $('feedback').textContent=warning;
 }
 function save(next,msg){
 try{validate(next);localStorage.setItem(storage,JSON.stringify(next));l=next;warning=msg;render();return true}
 catch(e){$('feedback').textContent='Não salvo. '+e.message;return false}
 }
 function change(key,fn){
 const next=structuredClone(l);fn(next[key]);
 if(key==='flows'){const date=(next.flows.length>l.flows.length?next.flows.at(-1):l.flows.find((f,i)=>JSON.stringify(f)!==JSON.stringify(next.flows[i]))).date;next.checks=next.checks.filter(c=>date<=c.start||date>c.date)}
 return save(next,key==='checks'?'Conferência atualizada.':'Salvo localmente. Confira os períodos afetados.');
 }
 $('scope').onchange=e=>{scope=e.target.value;render()};
 $('group').onchange=e=>{mode=e.target.value;render()};
 $('start').onchange=e=>{from=e.target.value;render()};
 $('end').onchange=e=>{to=e.target.value;render()};
 $('add').onclick=()=>{$('editor').open=true;$('account').value=scope==='all'?'etfs':scope;$('when').value=to;$('when').focus()};
 $('review').onclick=()=>{
 const fs=l.flows.filter(f=>f.date>from&&f.date<=to);
 const lines=keys.map(k=>scopes[k]+'  '+euro(fs.filter(f=>f.key===k).reduce((s,f)=>s+f.amount,0)));
 if(confirm('Conferir as três contas após '+br(from)+' até '+br(to)+' inclusive?\n'+lines.join('\n')+'\n'+(fs.length?fs.length+' lançamento(s). Todos os fluxos foram registrados?':'Confirmar que não houve aportes nem retiradas em nenhuma conta?')))change('checks',arr=>arr.push({start:from,date:to}));
 };
 $('movement').onsubmit=e=>{
 e.preventDefault();const f={date:$('when').value,key:$('account').value,amount:Number($('amount').value)*Number($('type').value)};
 if(l.flows.some(x=>x.key===f.key&&x.date===f.date&&x.amount===f.amount)&&!confirm('Já existe um lançamento igual. Registrar outro?'))return;
 if(change('flows',arr=>arr.push(f)))$('amount').value='';
 };
 $('balance').onsubmit=e=>{
 e.preventDefault();const b={date:$('asof').value};for(const k of keys)b[k]=Number($('b'+k).value);
 if(rows.some(r=>r.date===b.date)&&!confirm('Usar este saldo local em vez do saldo existente?'))return;
 const old=[from,to];from=to='';
 if(!change('balances',arr=>{const i=arr.findIndex(x=>x.date===b.date);if(i<0)arr.push(b);else arr[i]=b}))[from,to]=old;
 };
 $('entries').onclick=e=>{const {key,index}=e.target.dataset;if(key&&confirm('Excluir este registro local?'))change(key,arr=>arr.splice(+index,1))};
 $('backup').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(l,null,2)],{type:'application/json'}));a.download='fire-performance-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
 $('restore').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{const next=validate(JSON.parse(await file.text()));if(confirm('Substituir os dados locais por '+next.flows.length+' movimentações e '+next.balances.length+' saldos?')){from=to='';save(next,'Backup importado.')}}catch{$('feedback').textContent='Backup inválido. Dados locais preservados.'}
 e.target.value='';
 };
 render();
};
})();
