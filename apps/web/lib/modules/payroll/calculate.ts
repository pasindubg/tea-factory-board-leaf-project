import {groupDays,sum,type Records,type Employee} from "@/lib/shared/workforce/model";

const cents=(value:number)=>Math.round(Number(value)*100);
export function calculate(employee:Employee, records:Records) {
  const own=(row:{worker_id:string})=>row.worker_id===employee.id;
  const rates=[...records.rates].sort((a,b)=>b.day.localeCompare(a.day));
  const adjustments=records.adjustments.filter(own);
  const days=groupDays(records.shifts.filter(own)).map(([day,rows])=>{
    const rate=rates.find(r=>r.worker_id===employee.id && r.day<=day)
      ?? rates.find(r=>r.type_id===rows[0].type_id && r.day<=day);
    const minutes=sum(rows,s=>s.duration-s.unpaid);
    const manual=rows.filter(s=>s.wage!=null);
    const issue=!rate?"Missing rate":rate.basis==="Ledger"?
      (manual.length===1?"":"Enter one ledger wage"):manual.length?"Remove ledger wage":"";
    const regular=rate?Math.min(rate.regular,minutes):0;
    const overtime=rate?minutes-regular:0;
    const base=!rate||issue?0:rate.basis==="Ledger"?cents(manual[0].wage!):
      rate.basis==="Daily"?cents(rate.base):Math.round(cents(rate.base)*regular/60);
    const ot=!rate||issue?0:Math.round(cents(rate.ot)*overtime/60);
    return {day,minutes,regular,overtime,base,ot,gross:base+ot,issue,
      basis:rate?.basis};
  });
  const amount=(kind:string)=>sum(adjustments.filter(a=>a.kind===kind),a=>cents(a.amount));
  const allowance=amount("Allowance"),advance=amount("Advance"),deduction=amount("Deduction");
  const base=sum(days,d=>d.base),ot=sum(days,d=>d.ot);
  const issue=days.find(d=>d.issue)?.issue;
  return {...employee,days,adjustments,allowance,advance,deduction,base,ot,issue,
    minutes:sum(days,d=>d.minutes),regular:sum(days,d=>d.regular),overtime:sum(days,d=>d.overtime),
    net:issue?null:base+ot+allowance-advance-deduction};
}
