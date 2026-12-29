import type { PayFairDatabase } from "../db/database.js";
import { BobTestWallet, WalletNotice, parseTurbo } from "./bobTestWallet.js";
import { ProjectFinanceService } from "./projectFinanceService.js";

export function parseProjectOrder(text: string) {
  const normalised=text.trim().replace(/^(bob[, ]+)?please\s+(?=create\b)/i,"$1").replace(/^(?:bob[, ]+)?create (?:a )?(?!project\b)([a-z][a-z0-9 '’-]{0,59}) project(?=\s*[.\n;,])/i,"Create project $1");
  const match = /^(?:bob[, ]+)?create (?:a )?project(?: called)?(?:\s*[:\uFF1A]\s*|\s+)(.{1,64}?)(?:\s*[.:\n;,]\s*|\s+and\s+)(?:pay|send) (now|in ([1-9]\d{0,3}) minutes?)\s*:\s*([\s\S]+)$/i.exec(normalised);
  const hint = "Use Create project Wedding. Pay now: Video 10 XLM G…, Catering 10 XLM G… or Pay in 30 minutes: with full addresses. Nothing sent.";
  if (!match || Number(match[3]) > 1440) throw new WalletNotice(hint);
  const label = /^[A-Za-z][A-Za-z0-9 '’-]{0,59}$/;
  const name = match[1].trim();
  const blocked = /\b(?:not|never|stop|cancel|except|skip|without|don[’']?t|if|later|tomorrow|preview|draft|freighter|instead|delay|exclude|unless|hold|omit|ignore|maybe|wait|only|but)\b/i;
  if (!label.test(name) || blocked.test(text)) throw new WalletNotice(hint);
  // A complete destination ends each row. Never pair loose amounts with a separate list of addresses.
  const entries = match[4].trim().replace(/\.$/,"")
    .split(/(?<=\bG[A-Z2-7]{55})(?:\s*[,;]\s*(?:and\s+)?|\s+(?:and\s+)?)/i);
  const rows = entries.map((entry,index) => {
    const item=entry.replace(/^(?:-(?=\s+[a-zA-Z])|[*\u2022]|\d+[.)])\s+/,"");
    const roleFirst=/^(.+?)(?:\s*[:\uFF1A]\s*|\s+)(\d{1,12}(?:\.\d{1,7})?)\s+(XLM|USDC)\s+(?:to\s+)?(G[A-Z2-7]{55})$/i.exec(item);
    const amountFirst=/^(\d{1,12}(?:\.\d{1,7})?)\s+(XLM|USDC)\s+(?:to\s+)?(.+?)\s+(G[A-Z2-7]{55})$/i.exec(item);
    const role=(roleFirst?.[1] ?? amountFirst?.[3] ?? "").trim();
    if ((!roleFirst && !amountFirst) || !label.test(role) || /\b(?:xlm|usdc|pay|send|unless|only|hold|but|omit|ignore|maybe|wait)\b/i.test(role))
      throw new WalletNotice("I couldn't match recipient "+(index+1)+". Keep each name, amount, asset and full Stellar address together. Nothing sent.");
    return {role,amount:roleFirst?.[2] ?? amountFirst![1],asset:(roleFirst?.[3] ?? amountFirst![2]).toUpperCase(),address:roleFirst?.[4] ?? amountFirst![4]};
  });
  if (rows.length < 2 || new Set(rows.map(r=>r.role.toLowerCase())).size !== rows.length) throw new WalletNotice(hint);
  const transfer = "Send " + rows.map(r=>r.amount+" "+r.asset+" to "+r.address).join(", ");
  const parsed = parseTurbo(transfer);
  return {name, rows, transfer, minutes:Number(match[3] || 0), asset:parsed.asset, total:parsed.totalAmount};
}

type Job = {id:string;vault_id:string;project_id:string;command:string;revision:string;auth_hash:string;turbo_hash:string;due_at:string;state:string;reason:string|null;status?:string;tx_hash?:string};
const projection = "SELECT j.*,p.tx_hash,p.status FROM bob_project_jobs j LEFT JOIN bob_test_payments p ON p.vault_id=j.vault_id AND p.request_id=j.id ";
function present(job:Job) {
  const {name,rows,asset,total}=parseProjectOrder(job.command);
  return {id:job.id,projectId:job.project_id,name,rows,asset,total,due:job.due_at,state:job.status || job.state,reason:job.reason,hash:job.tx_hash};
}

export class BobProjectJobs {
  constructor(private database:PayFairDatabase,private wallet:BobTestWallet,private now=Date.now) {}
  private get db(){return this.database.db;}
  private async authorised(id:string,auth:string,turbo:string,revision:string,until:number) {
    const row = await this.db.prepare(`SELECT s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id
      JOIN bob_test_wallets w ON w.vault_id=u.vault_id WHERE u.vault_id=? AND s.token=? AND w.enabled_session=? AND w.revision=?`)
      .get(id,auth,turbo,revision);
    return !!row && Date.parse(String(row.expires_at)) > until;
  }

  async create(id:string,auth:string,turbo:string,revision:string,request:string,command:string) {
    const order=parseProjectOrder(command);
    const due=this.now()+order.minutes*60000;
    const projects=new ProjectFinanceService(this.database);
    const jobId=await this.db.transaction(async()=>{
      await this.db.lockRow("vaults",id);
      const prior=await this.db.prepare("SELECT command FROM bob_project_jobs WHERE vault_id=? AND id=?").get(id,request);
      if(prior) {
        if(prior.command!==command) throw new WalletNotice("This request already exists. Check Projects.");
        return request;
      }
      if(!await this.authorised(id,auth,turbo,revision,due)) throw new WalletNotice("Enable Turbo with enough session time for this payout. Nothing scheduled.");
      const source=await this.db.prepare("SELECT address FROM bob_test_wallets WHERE vault_id=?").get(id);
      if(order.rows.some(r=>r.address===source?.address)) throw new WalletNotice("Choose recipients other than the PayEven wallet.");
      const existing=await projects.findProjectByName(id,order.name);
      if(existing) {
        const last=await this.db.prepare(projection+"WHERE j.vault_id=? AND j.project_id=? AND j.state NOT IN ('cancelled','failed','expired') ORDER BY j.due_at DESC LIMIT 1").get(id,existing.id);
        if(last) {
          const previous=present(last as Job);
          const status=previous.state==="confirmed" ? "already has a confirmed payout" :
            previous.state==="scheduled" ? "already has a scheduled payout" : "has a payout awaiting confirmation";
          const targets=new Set(previous.rows.map(r=>r.address));
          const changed=order.rows.filter(r=>!targets.has(r.address)).length;
          const detail=changed===order.rows.length ? "None of the addresses you just provided are on that payout. " :
            changed ? "Some of the addresses are different. " : "";
          throw new WalletNotice(order.name+" "+status+". "+detail+"I blocked the new request. Check the original in Projects.");
        }
        const ours=await this.db.prepare("SELECT id FROM bob_project_jobs WHERE vault_id=? AND project_id=?").get(id,existing.id);
        if(!ours) throw new WalletNotice("That project already exists. Check Projects before issuing another payout.");
      }
      const project=existing ?? await projects.createProject(id,{name:order.name});
      await this.db.prepare(`INSERT INTO bob_project_jobs(id,vault_id,project_id,auth_hash,turbo_hash,revision,command,due_at,state)
        VALUES(?,?,?,?,?,?,?,?,'scheduled')`).run(request,id,project.id,auth,turbo,revision,command,new Date(due).toISOString());
      return request;
    });
    if(!order.minutes) await this.run(jobId);
    const row=await this.db.prepare(projection+"WHERE j.vault_id=? AND j.id=?").get(id,jobId);
    return present(row as Job);
  }

  async list(id:string) {
    const rows=await this.db.prepare(projection+"WHERE j.vault_id=? ORDER BY CASE WHEN j.state IN ('cancelled','failed','expired') THEN 1 ELSE 0 END, j.due_at DESC").all(id);
    return (rows as Job[]).map(present);
  }
  async cancel(id:string,job:string) {
    const update=await this.db.prepare("UPDATE bob_project_jobs SET state='cancelled' WHERE vault_id=? AND id=? AND state='scheduled'").run(id,job);
    if(!update.changes) throw new WalletNotice("This payout is no longer scheduled. Refresh Projects to check its status.");
  }
  private async run(jobId:string) {
    const job=await this.db.prepare("SELECT * FROM bob_project_jobs WHERE id=?").get(jobId) as Job|undefined;
    if(!job || job.state!=="scheduled" || Date.parse(job.due_at)>this.now()) return;
    const claimed=await this.db.prepare("UPDATE bob_project_jobs SET state='processing' WHERE id=? AND state='scheduled'").run(jobId);
    if(!claimed.changes) return;
    const finish=(state:string,reason:string|null=null)=>this.db.prepare("UPDATE bob_project_jobs SET state=?,reason=? WHERE id=?").run(state,reason,jobId);
    const valid=async()=>this.now()-Date.parse(job.due_at)<=300000 &&
      await this.authorised(job.vault_id,job.auth_hash,job.turbo_hash,job.revision,this.now());
    try {
      if(this.now()-Date.parse(job.due_at)>300000) {await finish("expired","The payment window passed. No automatic retry.");return;}
      if(!await valid()){await finish("cancelled","Turbo or the authorising session ended.");return;}
      const order=parseProjectOrder(job.command);
      const p=await this.wallet.send(job.vault_id,job.turbo_hash,job.revision,job.id,order.transfer,valid);
      await finish(p.status==="pending"?"submitted":p.status);
    } catch(error) {
      const recorded=await this.db.prepare("SELECT status FROM bob_test_payments WHERE vault_id=? AND request_id=?").get(job.vault_id,job.id);
      if(recorded) await finish(recorded.status==="pending"?"submitted":String(recorded.status));
      else await finish("failed",error instanceof WalletNotice?error.message:"Unable to prepare the transaction. Check wallet history.");
    }
  }

  async tick() {
    await this.db.prepare(`UPDATE bob_project_jobs SET state='cancelled',reason='Session or Turbo ended.'
      WHERE state='scheduled' AND NOT EXISTS (
        SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id JOIN bob_test_wallets w ON w.vault_id=u.vault_id
        WHERE u.vault_id=bob_project_jobs.vault_id AND s.token=bob_project_jobs.auth_hash AND s.expires_at>?
        AND w.revision=bob_project_jobs.revision AND w.enabled_session=bob_project_jobs.turbo_hash)`).run(new Date(this.now()).toISOString());
    // A worker that stopped before reserving a hash cannot be safely replayed.
    await this.db.prepare(`UPDATE bob_project_jobs SET state='expired',reason='Interrupted before submission. Check activity.'
      WHERE state='processing' AND due_at<? AND NOT EXISTS
      (SELECT 1 FROM bob_test_payments p WHERE p.vault_id=bob_project_jobs.vault_id AND p.request_id=bob_project_jobs.id)`)
      .run(new Date(this.now()-600000).toISOString());
    const due=await this.db.prepare("SELECT id FROM bob_project_jobs WHERE state='scheduled' AND due_at<=? ORDER BY due_at LIMIT 20").all(new Date(this.now()).toISOString());
    for(const row of due) await this.run(String(row.id));
    // Recover only by the existing receipt. A crash must never trigger another broadcast.
    const waiting=await this.db.prepare(projection+"WHERE j.state IN ('processing','submitted') AND p.tx_hash IS NOT NULL LIMIT 20").all();
    for(const job of waiting as Job[]){
      if(job.status==="pending") await this.wallet.reconcileRequest(job.vault_id,job.id).catch(()=>{});
      await this.db.prepare(`UPDATE bob_project_jobs SET state=(SELECT status FROM bob_test_payments WHERE vault_id=? AND request_id=?)
        WHERE id=? AND EXISTS(SELECT 1 FROM bob_test_payments WHERE vault_id=? AND request_id=? AND status IN ('confirmed','failed'))`)
        .run(job.vault_id,job.id,job.id,job.vault_id,job.id);
    }
  }
}
