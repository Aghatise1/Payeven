export type FxRate = { rate:number; date:string; source:"Frankfurter"; cached:boolean };
const minute = 60_000;
export function createRateFeed() {
  let saved: FxRate | undefined;
  let checked = 0, retryAt = 0;
  let loading: Promise<FxRate | null> | undefined;
  const recent = (date:string) => {
    const age = Date.now() - Date.parse(date + "T00:00:00Z");
    return age >= 0 && age < 5 * 86400000;
  };
  async function read():Promise<FxRate|null> {
    try {
      const res = await fetch("https://api.frankfurter.dev/v2/rate/USD/NGN", {signal:AbortSignal.timeout(3500)});
      if (!res.ok) throw Error("Exchange rate unavailable");
      const {rate,date,base,quote} = await res.json();
      if (base !== "USD" || quote !== "NGN" || !Number.isFinite(rate) || rate <= 0 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) || !recent(date) || (saved && date < saved.date)) throw Error("Invalid rate");
      saved = {rate,date,source:"Frankfurter",cached:false};
      checked = Date.now();
      retryAt = checked + 15 * minute;
    } catch {
      retryAt = Date.now() + minute;
      if (saved) saved = {...saved,cached:true};
    }
    return current();
  }
  function current() {
    return saved && recent(saved.date) && Date.now()-checked < 24*60*minute ? saved : null;
  }
  return function getRate() {
    if (Date.now()<retryAt) return Promise.resolve(current());
    return loading ??= read().finally(()=>{ loading=undefined });
  };
}
export const getRate = createRateFeed();
export const unavailable = "The USD/NGN rate is unavailable. Please try again shortly.";
export function rateLabel(fx:FxRate){
  return "$1 = ₦"+fx.rate.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:6})+
    " · Frankfurter · "+fx.date+(fx.cached?" (cached)":"");
}
