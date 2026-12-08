// MOTOR PURO DE CALCULADORA: sin DOM, estado de app, red ni persistencia.
const CalculatorEngine = (() => {
  const isOp = t => ["+","−","-","×","÷"].includes(t);
  function evaluate(tokens) {
    let t=(Array.isArray(tokens)?tokens:[]).map(String).slice();
    while(t.length&&isOp(t[t.length-1]))t.pop();
    if(!t.length)return null;
    let i=0, first=t[i++], sign=1;
    if(first==="-"||first==="−"){sign=-1;first=t[i++];}
    if(first===undefined||isOp(first)||!Number.isFinite(Number(first)))return null;
    let total=sign*Number(first), term=total, pending="+";
    while(i<t.length){
      let op=t[i++];if(!isOp(op))return null;
      if(i>=t.length)break;
      let raw=t[i++];if(isOp(raw)||raw.trim()===""||!Number.isFinite(Number(raw)))return null;
      const n=Number(raw);
      if(op==="×")term*=n;
      else if(op==="÷"){if(n===0)return NaN;term/=n}
      else {total+=term;pending=op;term=(op==="−"||op==="-")?-n:n}
    }
    return total+term;
  }
  function formatExpression(text){return String(text).replace(/\d+(\.\d*)?/g,m=>{const [whole,dec]=m.split(".");return Number(whole).toLocaleString("es-CO")+(dec!==undefined?","+dec:"")}).replace(/\s*([+−×÷-])\s*/g," $1 ")}
  function toPesos(value){const rounded=Math.round(Number(value));return Number.isSafeInteger(rounded)&&rounded>0?String(rounded):""}
  return {evaluate,formatExpression,toPesos};
})();