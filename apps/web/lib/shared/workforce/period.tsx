import {localDateString} from "@/lib/dates";

export function selectedMonth(input?:string){
  return input&&/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(input)?input:localDateString().slice(0,7);
}
export function Period({title,month}:{title:string;month:string}){
  return <header className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
    <h1 className="text-2xl font-semibold">{title}</h1>
    <form className="flex items-center gap-2">
      <input className="rounded-lg border p-2" name="month" type="month" aria-label="Reporting month" required defaultValue={month} min="2000-01" max="2100-12"/>
      <button className="rounded-lg bg-[var(--md-primary)] px-4 py-2 text-[var(--md-on-primary)]">View month</button>
    </form>
  </header>;
}
