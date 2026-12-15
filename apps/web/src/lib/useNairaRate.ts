import {useEffect,useState} from "react";
import {payfairApi,type NairaRate} from "./api";

export function useNairaRate(enabled:boolean) {
  const [fx,setFx]=useState<NairaRate|null>();
  useEffect(()=>{
    if (!enabled) return;
    let closed=false;
    let timer:number;
    let deadline:number;
    async function refresh(){
      deadline=window.setTimeout(()=>{if(!closed)setFx(null)},8000);
      const result=await payfairApi.nairaRate().catch(()=>null);
      window.clearTimeout(deadline);
      if(closed)return;
      setFx(result);
      timer=window.setTimeout(refresh,result ? 900000 : 60000);
    }
    void refresh();
    return ()=>{closed=true;window.clearTimeout(deadline);window.clearTimeout(timer)};
  },[enabled]);
  return fx;
}

export function describeRate(fx:NairaRate|null|undefined) {
  if(!fx)return fx===null?"USD rate unavailable · retrying shortly":"Checking USD rate…";
  return "$1 = ₦"+fx.rate.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:6})+
    " · "+fx.source+" · "+fx.date+(fx.cached?" (cached)":"");
}
