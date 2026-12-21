const fs=require('fs'),out='C:/Users/netes/.codex/visualizations/2026/12/19/01a28f15-4211-7021-a0b4-6bebe0878b6e/pedidos/';fs.mkdirSync(out,{recursive:true});
(async()=>{
const result=await require('../node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild').build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import {createRoot} from 'react-dom/client'
import {DashboardShell} from '@/components/dashboard/dashboard-shell'
import {DashboardOperationsProvider} from '@/components/dashboard/dashboard-operations-context'
import {QueryProvider} from '@/providers/query-provider'
import {OrdersPanel} from '@/components/dashboard/orders-panel'
import {getStoreLocalDate} from '@/lib/time/store-time'
let store={id:'demo',name:'Burger da Vila',slug:'burger-da-vila'},tz='America/Sao_Paulo'
let items=['Ana Souza','Pedro Lima','Lucas Alves','Maria Silva','João Costa','Beatriz Dias'].map((customerDisplayName,i)=>{
let date=new Date(Date.now()-[1,2,8,13,4,24][i]*60000).toISOString()
return {id:'o'+i,customerDisplayName,orderNumber:1286-i,modality:i%2&&i!==5?'PICKUP':'DELIVERY',paymentMethod:i%2?'CASH':'PIX',paymentStatus:i%2?'PENDING':'PAID',status:['PENDING','PENDING','PREPARING','PREPARING','READY','OUT_FOR_DELIVERY'][i],total:[5890,3290,7590,4490,6190,3890][i],itemCount:2,createdAt:date,statusChangedAt:date,stageStartedAt:date,stageAlerts:[],version:1,itemPreview:[[ 'X-Bacon','Cheeseburger','Combo da Vila','X-Salada','Burger duplo','X-Frango'][i],i%2?'Coca-Cola lata':'Batata frita'].map((productName,j)=>({productName,id:String(j),quantity:1})),nextActionLabel:['Aceitar','Aceitar','Marcar pronto','Marcar pronto','Despachar','Concluir'][i]}})
let board={summary:{newCount:2,preparingCount:2,readyCount:1,deliveryCount:1,delayedCount:0},operationalSla:{enabled:false,warningMinutes:30,criticalMinutes:45},lanes:Object.fromEntries(['NEW','PREPARATION','READY_AND_DELIVERY','FINISHED'].map((key,i)=>[key,{key,items:items.slice(i*2,i*2+2),total:i===3?0:2,nextCursor:null}]))}
createRoot(document.querySelector('#app')).render(<DashboardOperationsProvider><DashboardShell userName="Marina Lima" tenantRole="OWNER" stores={[store]} activeStore={store} activeStoreTimeZone={tz} initialNowIso={new Date().toISOString()} canViewOrders canOperatePos canViewCustomers canViewKds canViewReports canViewOffers canViewCoupons><QueryProvider><OrdersPanel storeId="demo" storeName={store.name} storeSlug={store.slug} timeZone={tz} initialLocalDate={getStoreLocalDate(new Date(),tz)} authorizationScope="demo:OWNER" initialBoard={board} notificationBaseline={{items:[],processedEventIds:[],nextCursor:'',hasMore:false}}/></QueryProvider></DashboardShell></DashboardOperationsProvider>)
`},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},plugins:[{name:'mock',setup(b){b.onLoad({filter:/admin-actions\.ts$/},a=>({contents:'export const cancelOrderAction=()=>{},refundOnlineAndCancelOrderAction=()=>{},markPaymentFailedAction=()=>{},refundPaymentAction=()=>{},retryFailedPaymentAction=()=>{},addInternalOrderNoteAction=()=>{},acceptOrderAction=()=>{},markOrderReadyAction=()=>{},dispatchOrderAction=()=>{},completeOrderAction=()=>{},confirmPaymentAction=()=>{},undoLastOrderTransitionAction=()=>{},startOrderPreparationAction=()=>{}'}));b.onLoad({filter:/\.tsx?$/},a=>/^['"]use server/.test(fs.readFileSync(a.path,'utf8'))?{contents:'module.exports={};exports.acceptOrderAction=exports.markOrderReadyAction=exports.dispatchOrderAction=exports.completeOrderAction=exports.confirmPaymentAction=()=>{};Object.assign(module.exports,exports)' }:undefined);b.onResolve({filter:/^next\/(navigation|link|image|dynamic)$/},a=>({path:a.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({loader:'tsx',resolveDir:process.cwd(),contents:'const params=new URLSearchParams();export const usePathname=()=>"/dashboard/orders",useSearchParams=()=>params,useRouter=()=>({replace(){},refresh(){}});export default '+({'next/link':'({prefetch,...p})=><a {...p}/>','next/image':'p=><img {...p}/>','next/dynamic':'()=>()=>null'}[a.path]||'null')}))}}]})
let folder='.next/dev/static/chunks/',css=fs.readFileSync(folder+fs.readdirSync(folder).find(n=>n.startsWith('[root')&&n.endsWith('.css')),'utf8')
let browser=await require('@playwright/test').chromium.launch({channel:'chrome'})
for(let [name,width,height] of [['desktop',1440,900],['mobile',390,844]]){
let p=await browser.newPage({viewport:{width,height},isMobile:width<500,hasTouch:width<500})
p.on('pageerror',e=>console.log(e.stack.slice(0,450)))
await p.route('**/*',r=>{let path=new URL(r.request().url()).pathname;return path.startsWith('/pwa/')?r.fulfill({path:'public'+path}):path.endsWith('.woff2')?r.fulfill({path:'.next/dev/static/media/'+path.split('/').pop()}):r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><body class="'+Array.from(css.matchAll(/\.([\w-]+__variable) /g),m=>m[1]).join(' ')+'"><div id="app"></div>'}):r.abort()})
await p.goto('http://localhost/dashboard/orders');await p.addStyleTag({content:css});await p.addScriptTag({content:result.outputFiles[0].text});await p.locator('article').first().waitFor({timeout:4000}).catch(()=>{});await p.waitForTimeout(1200);console.log((await p.locator('body').innerText()).slice(-310));await p.screenshot({path:out+name+'.png',animations:'disabled'})
}await browser.close()
})().catch(e=>{console.error(e.message);process.exit(1)})







