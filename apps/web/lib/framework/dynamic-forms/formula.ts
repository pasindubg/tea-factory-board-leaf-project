// Only decimal literals, stable field references and arithmetic operators reach storage.
type Reference = { id: string; name: string };
const precedence = (op: string) => op === "*" || op === "/" ? 2 : 1;
const literal = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export function compileFormula(source: string, fields: Reference[]) {
  if (source.length > 1000) throw new Error("Use at most 1,000 characters.");
  const output: string[] = [], operators: string[] = [];
  let operand = true;
  const invalid = () => new Error("Use [Field name], numbers, parentheses and + - * /.");
  for (let text = source.trim(); text;) {
    const token = /^(?:\[[^\]]+\]|\d+(?:\.\d+)?|\.\d+|[()+*/-])/.exec(text)?.[0];
    if (!token) throw invalid();
    text = text.slice(token.length).trimStart();
    if (operand) {
      if (token === "(") { operators.push(token); continue; }
      if (token === "-") { operators.push("neg"); continue; }
      if (token.startsWith("[")) {
        const name = token.slice(1, -1).trim();
        const field = fields.find(f => f.name === name);
        if (!field) throw new Error("Choose an active numeric field on this template: " + name);
        output.push("@" + field.id);
      } else if (literal.test(token) && Number(token) <= 1e9) output.push(token);
      else throw invalid();
      operand = false;
    } else if (token === ")") {
      while (operators.length && operators.at(-1) !== "(") output.push(operators.pop()!);
      if (operators.pop() !== "(") throw invalid();
    } else {
      if (!["+", "-", "*", "/"].includes(token)) throw invalid();
      while (operators.length && operators.at(-1) !== "(" &&
        (operators.at(-1) === "neg" || precedence(operators.at(-1)!) >= precedence(token))) output.push(operators.pop()!);
      operators.push(token);
      operand = true;
    }
  }
  if (operand || operators.includes("(")) throw invalid();
  output.push(...operators.reverse());
  if (output.length > 100) throw new Error("Simplify the formula to 100 terms and operators or fewer.");
  return output.join(" ");
}

export function displayFormula(program: string, fields: Reference[]) {
  const stack: string[] = [];
  for (const token of program.split(" ")) {
    if (token.startsWith("@")) stack.push("[" + (fields.find(f => f.id === token.slice(1))?.name ?? "Missing field") + "]");
    else if (literal.test(token)) stack.push(token);
    else if (token === "neg") stack.push("-" + stack.pop());
    else {
      const right = stack.pop();
      stack.push("(" + stack.pop() + " " + token + " " + right + ")");
    }
  }
  return stack[0] ?? "";
}

export function calculate(program: string, read: (id: string) => number | undefined) {
  const stack: number[] = [];
  const invalid = () => new Error("Invalid calculation.");
  for (const token of program.split(" ")) {
    if (token.startsWith("@")) {
      const value = read(token.slice(1));
      if (value == null) return undefined;
      stack.push(value);
    } else if (literal.test(token)) stack.push(Number(token));
    else {
      const b = stack.pop(), a = token === "neg" ? 0 : stack.pop();
      if (a == null || b == null) throw invalid();
      switch (token) {
        case "+": stack.push(a + b); break;
        case "-": case "neg": stack.push(a - b); break;
        case "*": stack.push(a * b); break;
        case "/":
          if (!b) throw new Error("Cannot divide by zero.");
          stack.push(a / b); break;
        default: throw invalid();
      }
    }
  }
  if (stack.length !== 1 || !Number.isFinite(stack[0])) throw invalid();
  return Number(stack[0].toFixed(6));
}
