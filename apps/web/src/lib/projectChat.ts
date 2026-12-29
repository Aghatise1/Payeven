import type { ProjectJob } from "./api";

// Keep the command compatible with local servers that expect a space after project.
export function projectCommand(text:string) {
  return text.replace(/^(bob[, ]+)?please\s+(?=create\b)/i,"$1").replace(/^((?:bob[, ]+)?create (?:a )?project(?: called)?)\s*[:\uFF1A]\s*/i,"$1 ");
}

export function projectName(text:string) {
  return /^(?:bob[, ]+)?create (?:a )?(?:project(?: called)?\s+([a-z][a-z0-9 '\u2019-]{0,59})|([a-z][a-z0-9 '\u2019-]{0,59}) project)(?:\s*[.:\n;,]\s*|\s+and\s+)(?:pay|send)\b/i
    .exec(projectCommand(text))?.slice(1).find(Boolean)?.trim();
}

export function previousPayout(text:string,jobs:ProjectJob[]) {
  const name=projectName(text);
  const job=jobs.find(j=>j.name.toLowerCase()===name?.toLowerCase() && j.state==="confirmed");
  if(!job) return;
  const addresses=text.match(/\bG[A-Z2-7]{55}\b/g) ?? [];
  const paid=new Set(job.rows.map(r=>r.address));
  const missing=addresses.filter(a=>!paid.has(a)).length;
  const detail=missing===addresses.length && missing ? "None of these addresses received that payout. " :
    missing ? "Some addresses differ from the original list. " : "";
  return job.name+" already has a confirmed payout of "+job.total.replace(/\.0+$/,"")+" "+job.asset+". "+
    detail+"I stopped this request. Ask me \"Who did you pay?\" for the original receipt.";
}

export function projectReply(j:ProjectJob, original=false) {
  if(j.state==="confirmed" && j.hash) {
    return "Confirmed on Stellar Testnet\n"+j.total+" "+j.asset+" to "+j.rows.length+" recipients\n"+
      j.rows.map(r=>"- "+r.address+" : "+r.amount+" "+j.asset+" | "+r.role).join("\n")+
      "\nProject: "+(original?"Original payout for ":"")+j.name+"\nTransaction: "+j.hash;
  }
  const status=j.state==="scheduled" ? "Scheduled for "+new Date(j.due).toLocaleString()+". Funds are not reserved. Keep Turbo on and stay signed in. Cancel in Projects." :
    ["failed","cancelled","expired"].includes(j.state) ? "This payout "+(j.state==="cancelled"?"was ":"")+j.state+"." :
    "I can\u2019t confirm this payout yet. Check Projects before retrying.";
  return j.name+" \u00b7 PayEven wallet \u00b7 "+j.total+" "+j.asset+"\n"+status+"\n"+
    j.rows.map(r=>r.role+" \u00b7 "+r.amount+" "+j.asset+" \u00b7 "+r.address).join("\n")+
    (j.reason?"\n"+j.reason:"")+(j.hash?"\nTransaction: "+j.hash:"");
}

export function chatFollowUp(text:string,history:{role:string;text:string}[]) {
  const thanks=/^(?:bob[ ,]+)?(?:thanks(?: a lot)?|thank you(?: so much)?|cheers)(?:[ ,]+bob)?[.! ]*$/i.test(text);
  const receipt=/^(?:bob[ ,]+)?(?:who did you pay|who got paid|who (?:received|got) (?:it|the money|the payment)|did they (?:receive|get) it|show (?:me )?(?:my |the |the original )?receipt)[.?! ]*$/i.test(text);
  const worked=/^(?:it|that) worked[!. ]*$/i.test(text);
  if(!thanks && !receipt && !worked) return;
  const last=[...history].reverse().find(m=>m.role==="user" && !/^(?:it worked|that worked|thanks|thank you(?: so much)?|ok|okay|who did you pay|who got paid|did they receive it|show me the receipt)[.!? ]*$/i.test(m.text));
  const name=last && projectName(last.text);
  if(receipt) return name ? {name} : undefined;
  const reply=history.at(-1)?.text || "";
  if(worked) {
    if(name && /^Confirmed on Stellar Testnet\n/.test(reply) && /\nTransaction: [a-f0-9]{64}$/i.test(reply))
      return {answer:"Great! Open Projects and select "+name+" to check each payment against the Stellar receipt."};
    return {answer:"Glad that worked!"};
  }
  if(name && /I stopped this request|I blocked the new request/.test(reply)) return {answer:"Anytime. The original "+name+" receipt is in Projects if you need to compare the addresses."};
  if(name && /^Confirmed on Stellar Testnet/.test(reply)) return {answer:"You\u2019re welcome. You can find the "+name+" receipt in Projects anytime."};
  return {answer:/^thanks/i.test(text)?"Anytime!":"You\u2019re very welcome."};
}
