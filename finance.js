const valid = n => Number.isFinite(Number(n));
export const investedAmount=(q,p)=>valid(q)&&valid(p)?Number(q)*Number(p):null;
export const marketValue=(q,p)=>valid(q)&&valid(p)?Number(q)*Number(p):null;
export const pnl=(q,buy,current)=>{const i=investedAmount(q,buy),m=marketValue(q,current);return i==null||m==null?null:m-i};
export const pnlPct=(buy,current)=>valid(buy)&&Number(buy)>0&&valid(current)?((Number(current)-Number(buy))/Number(buy))*100:null;
export function dailyReturns(rows){return rows.slice(1).flatMap((r,i)=>{const a=rows[i]?.price,b=r?.price;return valid(a)&&valid(b)&&Number(a)>0?[{date:r.date,value:Number(b)/Number(a)-1}]:[]})}
const sampleStd=a=>{if(a.length<2)return null;const m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1))};
export const volatility=returns=>{const s=sampleStd(returns.map(x=>x.value).filter(valid));return s==null?null:s*Math.sqrt(252)*100};
export function oneYearReturn(rows){if(rows.length<2)return null;const a=rows[0].price,b=rows.at(-1).price;return valid(a)&&Number(a)>0&&valid(b)?(Number(b)/Number(a)-1)*100:null}
export function cagr(rows){if(rows.length<2)return null;const a=rows[0],b=rows.at(-1),years=(new Date(b.date)-new Date(a.date))/(365.2425*864e5);return years>0&&a.price>0?((b.price/a.price)**(1/years)-1)*100:null}
export function maxDrawdown(rows){let peak=-Infinity,min=0;for(const r of rows){if(!valid(r.price)||r.price<=0)continue;peak=Math.max(peak,r.price);min=Math.min(min,r.price/peak-1)}return peak===-Infinity?null:min*100}
export function beta(stock,bench){const b=new Map(bench.map(x=>[x.date,x.value]));const pairs=stock.filter(x=>b.has(x.date)).map(x=>[x.value,b.get(x.date)]);if(pairs.length<30)return null;const mx=pairs.reduce((s,p)=>s+p[0],0)/pairs.length,my=pairs.reduce((s,p)=>s+p[1],0)/pairs.length;let cov=0,v=0;for(const [x,y] of pairs){cov+=(x-mx)*(y-my);v+=(y-my)**2}return v?cov/v:null}
export function portfolioTotals(h){const invested=h.reduce((s,x)=>s+(x.investedAmount||0),0),value=h.reduce((s,x)=>s+(x.marketValue||0),0);const sorted=[...h].filter(x=>x.marketValue!=null).sort((a,b)=>b.marketValue-a.marketValue);return {invested,value,pnl:value-invested,pnlPct:invested?((value-invested)/invested)*100:null,count:h.length,largest:value&&sorted[0]?sorted[0].marketValue/value*100:null,top3:value?sorted.slice(0,3).reduce((s,x)=>s+x.marketValue,0)/value*100:null}}
