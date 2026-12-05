import { useEffect, useRef, useState, type FormEvent } from "react";
import { readResource, runCommand } from "@/lib/api";
import { SignOutButton } from "@/components/SignOutButton";

type Grade = { code: string; name: string };

export default function StockHome() {
  const [grades, setGrades] = useState<Grade[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [grade, setGrade] = useState("");
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const pending = useRef<{ grade: string; quantityKg: string; id: string } | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    readResource<{ rows: Grade[] }>("stock.grades")
      .then(({ rows }) => { if (active) setGrades(rows); })
      .catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [attempt]);

  async function record(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setReceipt("");
    try {
      if (pending.current?.grade !== grade || pending.current.quantityKg !== quantity) {
        pending.current = { id: crypto.randomUUID(), grade, quantityKg: quantity };
      }
      await runCommand({ action: "stock.report.create", ...pending.current });
      pending.current = null;
      setReceipt(`Recorded ${quantity} kg of ${grade}.`);
      setGrade("");
      setQuantity("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the recording.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section className="stock-entry">
    <h1>Record tea stock</h1>
    <form onSubmit={record}>
      <label>Tea grade
        <select required value={grade} disabled={busy || !grades?.length} onChange={(event) => setGrade(event.target.value)}>
          <option value="">{grades === null ? (error ? "Grades unavailable" : "Loading grades…") : grades.length ? "Select a grade" : "No active grades"}</option>
          {grades?.map(({ code, name }) => <option key={code} value={code}>{code === name ? code : `${code} — ${name}`}</option>)}
        </select>
      </label>
      <label>Remaining quantity (kg)
        <input required inputMode="decimal" pattern="[0-9]{1,8}([.][0-9]{1,2})?" title="Enter kilograms with up to two decimal places"
          disabled={busy} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </label>
      <button type="submit" disabled={busy || !grade || !quantity}>{busy ? "Recording…" : "Record stock"}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {((error && !grades) || grades?.length === 0) && <button onClick={() => { setError(""); setGrades(null); setAttempt(attempt + 1); }}>Reload grades</button>}
    {receipt && <p role="status">{receipt}</p>}
    <SignOutButton />
  </section>;
}
