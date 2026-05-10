import { useState, useEffect, useRef } from "react";

const STORAGE_KEY = "lifetracker_v3";
const defaultDay = () => ({ date: new Date().toISOString().split("T")[0], calories: 0, protein: 0, carbs: 0, fat: 0, water: 0, sleep: 0, sleepQuality: 3, steps: 0, mood: 3, social: [], notes: "", meals: [] });
const defaultGoals = { calories: 2200, protein: 150, carbs: 220, fat: 70, water: 8, sleep: 8, steps: 10000, workoutDays: 4 };
const TABS = ["Dashboard","Nutrition","Sleep","Water","Social","Body AI","Meal Plan","Goals","History"];
const ICONS = { Dashboard:"◈", Nutrition:"⊕", Sleep:"◑", Water:"◎", Social:"◉", "Body AI":"⬡", "Meal Plan":"⊞", Goals:"◇", History:"≡" };
const moodColors = ["","#ef4444","#f97316","#eab308","#22c55e","#3b82f6"];
const moodLabels = ["","Awful","Bad","Okay","Good","Great"];

/* ─── shared primitives ─── */
function Ring({ value, max, size=80, stroke=8, color="#a78bfa", label, sublabel }) {
  const r=(size-stroke)/2,circ=2*Math.PI*r,dash=Math.min(value/max,1)*circ;
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
      <svg width={size} height={size} style={{transform:"rotate(-90deg)"}}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke}/>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" style={{transition:"stroke-dasharray 0.6s cubic-bezier(0.34,1.56,0.64,1)"}}/>
      </svg>
      <div style={{marginTop:-size/2-4,textAlign:"center",pointerEvents:"none"}}>
        <div style={{fontSize:size===80?18:14,fontWeight:700,color:"#f1f5f9"}}>{label}</div>
        {sublabel&&<div style={{fontSize:10,color:"rgba(255,255,255,0.4)",marginTop:1}}>{sublabel}</div>}
      </div>
      <div style={{height:size/2-8}}/>
    </div>
  );
}
function Stepper({ value, onChange, step=1, min=0, max=9999, unit="" }) {
  return (
    <div style={{display:"flex",alignItems:"center",gap:10,background:"rgba(255,255,255,0.05)",borderRadius:12,padding:"6px 10px"}}>
      <button onClick={()=>onChange(Math.max(min,+(value-step).toFixed(2)))} style={{width:28,height:28,borderRadius:8,border:"none",background:"rgba(255,255,255,0.1)",color:"#f1f5f9",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>−</button>
      <span style={{minWidth:52,textAlign:"center",fontSize:15,fontWeight:700,color:"#f1f5f9"}}>{value}{unit}</span>
      <button onClick={()=>onChange(Math.min(max,+(value+step).toFixed(2)))} style={{width:28,height:28,borderRadius:8,border:"none",background:"rgba(167,139,250,0.3)",color:"#a78bfa",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>+</button>
    </div>
  );
}
function Card({ children, style={} }) {
  return <div style={{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:20,padding:20,backdropFilter:"blur(12px)",...style}}>{children}</div>;
}
function SectionTitle({ children, color }) {
  return <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.12em",color:color||"rgba(255,255,255,0.35)",textTransform:"uppercase",marginBottom:14}}>{children}</div>;
}
function ProgressBar({ value, max, color="#a78bfa", height=6 }) {
  return (
    <div style={{background:"rgba(255,255,255,0.08)",borderRadius:99,height,overflow:"hidden"}}>
      <div style={{width:`${Math.min(100,(value/max)*100)}%`,background:color,height:"100%",borderRadius:99,transition:"width 0.5s ease"}}/>
    </div>
  );
}
function Spinner({ text="Analyzing with AI…" }) {
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:14,padding:"36px 0"}}>
      <div style={{width:44,height:44,border:"3px solid rgba(167,139,250,0.15)",borderTop:"3px solid #a78bfa",borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
      <div style={{color:"rgba(255,255,255,0.4)",fontSize:13}}>{text}</div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
function ErrBox({ msg }) {
  return <div style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.3)",borderRadius:12,padding:"12px 16px",color:"#ef4444",fontSize:13}}>{msg}</div>;
}

async function callClaude(messages, system, maxTok=1800) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ model:"claude-sonnet-4-20250514", max_tokens:maxTok, system, messages }),
  });
  const data = await res.json();
  return data.content?.map(b=>b.text||"").join("\n")||"";
}

/* ════════════════════════════════════════════════════════════
   FOOD ANALYZER — inside Meal Plan tab
════════════════════════════════════════════════════════════ */
function FoodAnalyzer({ goals }) {
  const [foodImage, setFoodImage] = useState(null);
  const [desc, setDesc] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef();

  const handleFile = (e) => {
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = () => setFoodImage({ base64:r.result.split(",")[1], mime:f.type, preview:r.result });
    r.readAsDataURL(f);
  };

  const analyze = async () => {
    if(!foodImage && !desc.trim()) return;
    setLoading(true); setError(""); setResult(null);
    try {
      const userContent = [];
      if(foodImage) userContent.push({ type:"image", source:{ type:"base64", media_type:foodImage.mime, data:foodImage.base64 }});
      userContent.push({ type:"text", text:
        `Analyze this food${desc ? ` (described as: "${desc}")` : ""}. My daily goals: ${goals.calories} kcal, ${goals.protein}g protein, ${goals.carbs}g carbs, ${goals.fat}g fat.

Respond ONLY in this JSON (no markdown, no fences):
{
  "foodName": "what the food is",
  "servingSize": "estimated portion",
  "calories": 450,
  "protein": 22,
  "carbs": 48,
  "fat": 18,
  "fiber": 4,
  "sugar": 8,
  "sodium": 620,
  "vitamins": ["Vitamin C", "Iron", "Calcium"],
  "healthScore": 72,
  "healthScoreReason": "1 sentence why",
  "pros": ["nutritional benefit 1", "benefit 2", "benefit 3"],
  "cons": ["downside 1", "downside 2"],
  "whatToAdd": [
    { "item": "food to add", "reason": "why it helps", "macroBoost": "e.g. +15g protein" },
    { "item": "food to add", "reason": "why it helps", "macroBoost": "e.g. +5g fiber" },
    { "item": "food to add", "reason": "why it helps", "macroBoost": "e.g. +10g healthy fat" }
  ],
  "betterAlternative": "a healthier swap suggestion",
  "goalImpact": "1-2 sentences on how this fits or doesn't fit your daily goal"
}`
      });
      const raw = await callClaude([{role:"user",content:userContent}],
        "You are an expert nutritionist. Analyze food from photos or descriptions. Return valid JSON only, no preamble.", 1200);
      const clean = raw.replace(/```json|```/g,"").trim();
      setResult(JSON.parse(clean));
    } catch(e) {
      setError("Could not analyze — try a clearer photo or add a description."); console.error(e);
    }
    setLoading(false);
  };

  const scoreColor = result ? (result.healthScore>=75?"#22c55e":result.healthScore>=50?"#eab308":"#ef4444") : "#888";
  const macroColors = { calories:"#f97316", protein:"#a78bfa", carbs:"#fbbf24", fat:"#38bdf8", fiber:"#22c55e", sugar:"#ef4444", sodium:"#94a3b8" };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{background:"linear-gradient(135deg,rgba(251,191,36,0.08),rgba(249,115,22,0.05))",border:"1px solid rgba(251,191,36,0.15)",borderRadius:20,padding:20}}>
        <SectionTitle color="rgba(251,191,36,0.7)">🔍 AI Food Analyzer</SectionTitle>
        <div style={{fontSize:13,color:"rgba(255,255,255,0.45)",marginBottom:16,marginTop:-8}}>Photo or describe your meal — AI breaks down every macro & tells you what to add</div>

        {/* Upload */}
        <div onClick={()=>fileRef.current.click()}
          style={{border:"2px dashed rgba(251,191,36,0.3)",borderRadius:14,padding:"22px",textAlign:"center",cursor:"pointer",background:"rgba(251,191,36,0.03)",marginBottom:12}}>
          <div style={{fontSize:30,marginBottom:6}}>🍽️</div>
          <div style={{fontWeight:600,color:"rgba(255,255,255,0.5)",fontSize:13}}>{foodImage?"Change photo":"Upload food photo"}</div>
          <div style={{fontSize:11,color:"rgba(255,255,255,0.25)",marginTop:3}}>Works with any meal, snack, or drink</div>
          <input ref={fileRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleFile}/>
        </div>

        {foodImage && (
          <div style={{position:"relative",display:"inline-block",marginBottom:12}}>
            <img src={foodImage.preview} alt="food" style={{width:120,height:90,objectFit:"cover",borderRadius:12,border:"1px solid rgba(251,191,36,0.3)"}}/>
            <button onClick={()=>setFoodImage(null)} style={{position:"absolute",top:4,right:4,width:20,height:20,borderRadius:"50%",border:"none",background:"rgba(239,68,68,0.85)",color:"#fff",cursor:"pointer",fontSize:12,display:"flex",alignItems:"center",justifyContent:"center"}}>×</button>
          </div>
        )}

        <input value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Or describe the food… (e.g. grilled chicken with rice and broccoli)"
          style={{width:"100%",background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit",boxSizing:"border-box",marginBottom:12}}/>

        <button onClick={analyze} disabled={loading||(!foodImage&&!desc.trim())}
          style={{width:"100%",background:(loading||(!foodImage&&!desc.trim()))?"rgba(255,255,255,0.05)":"linear-gradient(135deg,#f97316,#fbbf24)",border:"none",borderRadius:12,padding:"12px",color:(loading||(!foodImage&&!desc.trim()))?"rgba(255,255,255,0.25)":"#000",cursor:(loading||(!foodImage&&!desc.trim()))?"not-allowed":"pointer",fontSize:14,fontWeight:800,letterSpacing:"0.02em"}}>
          {loading?"Scanning food…":"🔬 Analyze This Food"}
        </button>
      </div>

      {error&&<ErrBox msg={error}/>}
      {loading&&<Spinner text="Identifying nutrients & macros…"/>}

      {result&&!loading&&(
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {/* Header */}
          <Card style={{background:"rgba(255,255,255,0.05)"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:12}}>
              <div>
                <div style={{fontSize:20,fontWeight:800,marginBottom:2}}>{result.foodName}</div>
                <div style={{fontSize:12,color:"rgba(255,255,255,0.4)"}}>Est. serving: {result.servingSize}</div>
              </div>
              <div style={{textAlign:"center"}}>
                <div style={{fontSize:11,color:"rgba(255,255,255,0.35)",marginBottom:3}}>HEALTH SCORE</div>
                <div style={{fontSize:36,fontWeight:900,color:scoreColor,lineHeight:1}}>{result.healthScore}</div>
                <div style={{fontSize:10,color:"rgba(255,255,255,0.35)"}}>/100</div>
              </div>
            </div>
            <div style={{fontSize:12,color:"rgba(255,255,255,0.45)",marginTop:10,fontStyle:"italic"}}>{result.healthScoreReason}</div>
          </Card>

          {/* Macro rings */}
          <Card>
            <SectionTitle>Nutritional Breakdown</SectionTitle>
            <div style={{display:"flex",flexWrap:"wrap",gap:6,justifyContent:"space-around",marginBottom:16}}>
              <Ring value={result.calories} max={goals.calories} size={80} color="#f97316" label={result.calories} sublabel="kcal"/>
              <Ring value={result.protein} max={goals.protein} size={80} color="#a78bfa" label={`${result.protein}g`} sublabel="protein"/>
              <Ring value={result.carbs} max={goals.carbs} size={80} color="#fbbf24" label={`${result.carbs}g`} sublabel="carbs"/>
              <Ring value={result.fat} max={goals.fat} size={80} color="#38bdf8" label={`${result.fat}g`} sublabel="fat"/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(110px,1fr))",gap:8}}>
              {[
                {l:"Fiber",v:`${result.fiber}g`,c:"#22c55e"},
                {l:"Sugar",v:`${result.sugar}g`,c:"#ef4444"},
                {l:"Sodium",v:`${result.sodium}mg`,c:"#94a3b8"},
              ].map(n=>(
                <div key={n.l} style={{background:"rgba(255,255,255,0.04)",borderRadius:10,padding:"10px 12px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <span style={{fontSize:12,color:"rgba(255,255,255,0.45)"}}>{n.l}</span>
                  <span style={{fontSize:14,fontWeight:700,color:n.c}}>{n.v}</span>
                </div>
              ))}
            </div>
            {result.vitamins?.length>0&&(
              <div style={{marginTop:12,display:"flex",flexWrap:"wrap",gap:6}}>
                {result.vitamins.map((v,i)=>(
                  <span key={i} style={{background:"rgba(34,197,94,0.12)",border:"1px solid rgba(34,197,94,0.2)",borderRadius:8,padding:"3px 10px",fontSize:11,color:"#22c55e",fontWeight:600}}>{v}</span>
                ))}
              </div>
            )}
          </Card>

          {/* Goal impact */}
          <Card style={{borderColor:"rgba(56,189,248,0.2)",background:"rgba(56,189,248,0.04)"}}>
            <SectionTitle color="rgba(56,189,248,0.6)">Goal Impact</SectionTitle>
            <div style={{fontSize:13,color:"rgba(255,255,255,0.65)",lineHeight:1.7}}>{result.goalImpact}</div>
            <div style={{marginTop:12,display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
              {(result.pros||[]).slice(0,3).map((p,i)=>(
                <div key={i} style={{display:"flex",gap:6,fontSize:12,color:"rgba(255,255,255,0.55)"}}>
                  <span style={{color:"#22c55e",flexShrink:0}}>✓</span>{p}
                </div>
              ))}
              {(result.cons||[]).map((c,i)=>(
                <div key={i} style={{display:"flex",gap:6,fontSize:12,color:"rgba(255,255,255,0.55)"}}>
                  <span style={{color:"#ef4444",flexShrink:0}}>✗</span>{c}
                </div>
              ))}
            </div>
          </Card>

          {/* What to add */}
          <Card style={{borderColor:"rgba(167,139,250,0.2)",background:"rgba(124,58,237,0.06)"}}>
            <SectionTitle color="rgba(167,139,250,0.7)">What to Add to This Meal</SectionTitle>
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              {(result.whatToAdd||[]).map((w,i)=>(
                <div key={i} style={{display:"flex",gap:12,alignItems:"flex-start",background:"rgba(167,139,250,0.07)",borderRadius:12,padding:"12px 14px",border:"1px solid rgba(167,139,250,0.12)"}}>
                  <div style={{width:32,height:32,borderRadius:10,background:"rgba(167,139,250,0.2)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,flexShrink:0}}>+</div>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:700,fontSize:14,color:"#f1f5f9",marginBottom:2}}>{w.item}</div>
                    <div style={{fontSize:12,color:"rgba(255,255,255,0.45)",marginBottom:4}}>{w.reason}</div>
                    <span style={{background:"rgba(167,139,250,0.15)",borderRadius:6,padding:"2px 8px",fontSize:11,color:"#a78bfa",fontWeight:600}}>{w.macroBoost}</span>
                  </div>
                </div>
              ))}
            </div>
            {result.betterAlternative&&(
              <div style={{marginTop:14,background:"rgba(34,197,94,0.08)",borderRadius:12,padding:"12px 14px",border:"1px solid rgba(34,197,94,0.15)"}}>
                <div style={{fontSize:11,color:"#22c55e",fontWeight:700,marginBottom:4,letterSpacing:"0.08em"}}>HEALTHIER SWAP</div>
                <div style={{fontSize:13,color:"rgba(255,255,255,0.62)"}}>{result.betterAlternative}</div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   WORKOUT ROUTINES — inside Meal Plan tab
════════════════════════════════════════════════════════════ */
function WorkoutRoutines() {
  const [bodyImage, setBodyImage] = useState(null);
  const [stats, setStats] = useState({ age:"", gender:"", height:"", weight:"", fitnessLevel:"beginner", focus:"full body", equipment:"gym" });
  const [routines, setRoutines] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeRoutine, setActiveRoutine] = useState(0);
  const [activeDay, setActiveDay] = useState(0);
  const fileRef = useRef();

  const handleFile = (e) => {
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = () => setBodyImage({ base64:r.result.split(",")[1], mime:f.type, preview:r.result });
    r.readAsDataURL(f);
  };

  const generate = async () => {
    setLoading(true); setError(""); setRoutines(null);
    try {
      const userContent = [];
      if(bodyImage) userContent.push({ type:"image", source:{ type:"base64", media_type:bodyImage.mime, data:bodyImage.base64 }});
      userContent.push({ type:"text", text:
        `Create comprehensive workout routines for me. Stats: Age ${stats.age||"unknown"}, Gender: ${stats.gender||"unknown"}, Height: ${stats.height||"unknown"}, Weight: ${stats.weight||"unknown"}, Fitness level: ${stats.fitnessLevel}, Primary focus: ${stats.focus}, Equipment: ${stats.equipment}.${bodyImage?" I included a body photo.":""}

Generate 3 distinct workout plans. Respond ONLY in JSON (no markdown):
{
  "bodyObservations": "1-2 sentences based on photo or general advice",
  "routines": [
    {
      "name": "Abs & Core Shred",
      "goal": "6-pack abs and core strength",
      "color": "#f97316",
      "emoji": "🔥",
      "frequency": "4x per week",
      "duration": "35 min",
      "overview": "brief description",
      "days": [
        {
          "day": "Day 1",
          "title": "session title",
          "warmup": "2-3 sentence warmup",
          "exercises": [
            {"name":"Exercise","sets":"3","reps":"15-20","rest":"30s","muscles":"target muscles","form":"key form tip","difficulty":"Medium"},
            {"name":"Exercise","sets":"4","reps":"12","rest":"45s","muscles":"target muscles","form":"key form tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"60s","rest":"30s","muscles":"target muscles","form":"key form tip","difficulty":"Medium"}
          ],
          "cooldown": "brief cooldown"
        },
        {
          "day": "Day 2",
          "title": "session title",
          "warmup": "warmup",
          "exercises": [
            {"name":"Exercise","sets":"3","reps":"12","rest":"45s","muscles":"muscles","form":"tip","difficulty":"Medium"},
            {"name":"Exercise","sets":"3","reps":"15","rest":"30s","muscles":"muscles","form":"tip","difficulty":"Easy"}
          ],
          "cooldown": "cooldown"
        }
      ],
      "tips": ["tip1", "tip2", "tip3"],
      "progressionPlan": "how to progress each week"
    },
    {
      "name": "Arms & Upper Body Sculptor",
      "goal": "bigger arms, defined shoulders and chest",
      "color": "#a78bfa",
      "emoji": "💪",
      "frequency": "3x per week",
      "duration": "45 min",
      "overview": "brief description",
      "days": [
        {
          "day": "Day 1",
          "title": "Biceps & Chest Power",
          "warmup": "warmup description",
          "exercises": [
            {"name":"Exercise","sets":"4","reps":"8-10","rest":"60s","muscles":"muscles","form":"tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"12","rest":"45s","muscles":"muscles","form":"tip","difficulty":"Medium"}
          ],
          "cooldown": "cooldown"
        },
        {
          "day": "Day 2",
          "title": "Triceps & Shoulders",
          "warmup": "warmup",
          "exercises": [
            {"name":"Exercise","sets":"4","reps":"10","rest":"60s","muscles":"muscles","form":"tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"12","rest":"45s","muscles":"muscles","form":"tip","difficulty":"Medium"}
          ],
          "cooldown": "cooldown"
        }
      ],
      "tips": ["tip1", "tip2", "tip3"],
      "progressionPlan": "progression plan"
    },
    {
      "name": "Full Body Athletic",
      "goal": "overall fitness, strength and athleticism",
      "color": "#22c55e",
      "emoji": "⚡",
      "frequency": "5x per week",
      "duration": "50 min",
      "overview": "brief description",
      "days": [
        {
          "day": "Day 1",
          "title": "Push Power",
          "warmup": "warmup",
          "exercises": [
            {"name":"Exercise","sets":"4","reps":"8","rest":"90s","muscles":"muscles","form":"tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"12","rest":"60s","muscles":"muscles","form":"tip","difficulty":"Medium"}
          ],
          "cooldown": "cooldown"
        },
        {
          "day": "Day 2",
          "title": "Pull & Back",
          "warmup": "warmup",
          "exercises": [
            {"name":"Exercise","sets":"4","reps":"8","rest":"90s","muscles":"muscles","form":"tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"10","rest":"60s","muscles":"muscles","form":"tip","difficulty":"Medium"}
          ],
          "cooldown": "cooldown"
        },
        {
          "day": "Day 3",
          "title": "Legs & Glutes",
          "warmup": "warmup",
          "exercises": [
            {"name":"Exercise","sets":"4","reps":"10","rest":"90s","muscles":"muscles","form":"tip","difficulty":"Hard"},
            {"name":"Exercise","sets":"3","reps":"12","rest":"60s","muscles":"muscles","form":"tip","difficulty":"Medium"}
          ],
          "cooldown": "cooldown"
        }
      ],
      "tips": ["tip1", "tip2", "tip3"],
      "progressionPlan": "progression plan"
    }
  ]
}`
      });
      const raw = await callClaude([{role:"user",content:userContent}],
        "You are an elite personal trainer. Create specific, science-backed workout routines. Include detailed form cues. Return valid JSON only.", 2000);
      const clean = raw.replace(/```json|```/g,"").trim();
      setRoutines(JSON.parse(clean));
      setActiveRoutine(0); setActiveDay(0);
    } catch(e) {
      setError("Failed to generate routines — please try again."); console.error(e);
    }
    setLoading(false);
  };

  const diffColor = d => d==="Easy"?"#22c55e":d==="Medium"?"#eab308":"#ef4444";

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{background:"linear-gradient(135deg,rgba(34,197,94,0.08),rgba(16,185,129,0.04))",border:"1px solid rgba(34,197,94,0.15)",borderRadius:20,padding:20}}>
        <SectionTitle color="rgba(34,197,94,0.7)">💪 AI Workout Routines</SectionTitle>
        <div style={{fontSize:13,color:"rgba(255,255,255,0.45)",marginBottom:16,marginTop:-8}}>Get 3 custom routines — abs, arms & full body — built for your physique</div>

        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:10,marginBottom:12}}>
          {[{k:"age",p:"Age"},{k:"gender",p:"Gender"},{k:"height",p:"Height"},{k:"weight",p:"Weight"}].map(f=>(
            <input key={f.k} value={stats[f.k]} onChange={e=>setStats(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}
              style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"9px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}/>
          ))}
          <select value={stats.fitnessLevel} onChange={e=>setStats(p=>({...p,fitnessLevel:e.target.value}))}
            style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"9px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
            {["beginner","intermediate","advanced","athlete"].map(o=><option key={o} value={o}>{o}</option>)}
          </select>
          <select value={stats.focus} onChange={e=>setStats(p=>({...p,focus:e.target.value}))}
            style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"9px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
            {["full body","abs & core","arms","upper body","lower body","cardio & endurance"].map(o=><option key={o} value={o}>{o}</option>)}
          </select>
          <select value={stats.equipment} onChange={e=>setStats(p=>({...p,equipment:e.target.value}))}
            style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"9px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
            {["gym","home with weights","bodyweight only","resistance bands","full gym + cables"].map(o=><option key={o} value={o}>{o}</option>)}
          </select>
        </div>

        <div onClick={()=>fileRef.current.click()}
          style={{border:"2px dashed rgba(34,197,94,0.25)",borderRadius:12,padding:"14px",textAlign:"center",cursor:"pointer",background:"rgba(34,197,94,0.02)",marginBottom:12,display:"flex",alignItems:"center",gap:12,justifyContent:"center"}}>
          {bodyImage
            ? <><img src={bodyImage.preview} alt="body" style={{width:50,height:60,objectFit:"cover",borderRadius:8,border:"1px solid rgba(34,197,94,0.3)"}}/><span style={{fontSize:13,color:"rgba(255,255,255,0.45)"}}>Photo added — tap to change</span></>
            : <><span style={{fontSize:22}}>📸</span><span style={{fontSize:13,color:"rgba(255,255,255,0.4)"}}>Add body photo for personalised routines (optional)</span></>
          }
          <input ref={fileRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleFile}/>
        </div>

        <button onClick={generate} disabled={loading}
          style={{width:"100%",background:loading?"rgba(255,255,255,0.05)":"linear-gradient(135deg,#16a34a,#22c55e)",border:"none",borderRadius:12,padding:"13px",color:loading?"rgba(255,255,255,0.25)":"#fff",cursor:loading?"not-allowed":"pointer",fontSize:14,fontWeight:800}}>
          {loading?"Building routines…":"⚡ Generate My 3 Workout Routines"}
        </button>
      </div>

      {error&&<ErrBox msg={error}/>}
      {loading&&<Spinner text="Building personalised workout routines…"/>}

      {routines&&!loading&&(
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {routines.bodyObservations&&(
            <Card style={{borderColor:"rgba(34,197,94,0.2)",background:"rgba(34,197,94,0.05)"}}>
              <div style={{fontSize:13,color:"rgba(255,255,255,0.65)",lineHeight:1.7}}>{routines.bodyObservations}</div>
            </Card>
          )}

          {/* Routine selector tabs */}
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {(routines.routines||[]).map((rt,i)=>(
              <button key={i} onClick={()=>{setActiveRoutine(i);setActiveDay(0);}}
                style={{flex:1,minWidth:100,padding:"10px 12px",borderRadius:14,border:"1px solid",borderColor:activeRoutine===i?rt.color:"rgba(255,255,255,0.1)",background:activeRoutine===i?`${rt.color}18`:"transparent",color:activeRoutine===i?rt.color:"rgba(255,255,255,0.4)",cursor:"pointer",fontSize:12,fontWeight:700,transition:"all 0.2s",textAlign:"center"}}>
                <div style={{fontSize:18,marginBottom:3}}>{rt.emoji}</div>
                <div>{rt.name}</div>
              </button>
            ))}
          </div>

          {routines.routines?.[activeRoutine]&&(()=>{
            const rt = routines.routines[activeRoutine];
            return (
              <div style={{display:"flex",flexDirection:"column",gap:12}}>
                {/* Routine header */}
                <Card style={{borderColor:`${rt.color}30`,background:`${rt.color}08`}}>
                  <div style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:10,marginBottom:8}}>
                    <div>
                      <div style={{fontSize:20,fontWeight:800,color:rt.color,marginBottom:2}}>{rt.emoji} {rt.name}</div>
                      <div style={{fontSize:13,color:"rgba(255,255,255,0.45)"}}>{rt.goal}</div>
                    </div>
                    <div style={{display:"flex",gap:8}}>
                      {[{l:"Frequency",v:rt.frequency},{l:"Duration",v:rt.duration}].map(s=>(
                        <div key={s.l} style={{background:"rgba(255,255,255,0.06)",borderRadius:10,padding:"8px 12px",textAlign:"center"}}>
                          <div style={{fontSize:10,color:"rgba(255,255,255,0.3)",marginBottom:2}}>{s.l}</div>
                          <div style={{fontSize:13,fontWeight:700,color:rt.color}}>{s.v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{fontSize:13,color:"rgba(255,255,255,0.55)",lineHeight:1.6}}>{rt.overview}</div>
                </Card>

                {/* Day selector */}
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                  {(rt.days||[]).map((d,i)=>(
                    <button key={i} onClick={()=>setActiveDay(i)}
                      style={{padding:"6px 14px",borderRadius:10,border:"1px solid",borderColor:activeDay===i?rt.color:"rgba(255,255,255,0.1)",background:activeDay===i?`${rt.color}18`:"transparent",color:activeDay===i?rt.color:"rgba(255,255,255,0.4)",cursor:"pointer",fontSize:12,fontWeight:600}}>
                      {d.day}
                    </button>
                  ))}
                </div>

                {rt.days?.[activeDay]&&(()=>{
                  const day = rt.days[activeDay];
                  return (
                    <div style={{display:"flex",flexDirection:"column",gap:10}}>
                      <div style={{fontSize:17,fontWeight:800,color:"#f1f5f9"}}>{day.title}</div>

                      {/* Warmup */}
                      <div style={{background:"rgba(251,191,36,0.08)",border:"1px solid rgba(251,191,36,0.15)",borderRadius:12,padding:"12px 14px"}}>
                        <div style={{fontSize:10,fontWeight:700,color:"#fbbf24",letterSpacing:"0.1em",marginBottom:4}}>WARM UP</div>
                        <div style={{fontSize:13,color:"rgba(255,255,255,0.58)",lineHeight:1.6}}>{day.warmup}</div>
                      </div>

                      {/* Exercises */}
                      <div style={{display:"flex",flexDirection:"column",gap:8}}>
                        {(day.exercises||[]).map((ex,j)=>(
                          <Card key={j} style={{padding:14,borderLeft:`3px solid ${rt.color}`,borderRadius:"4px 14px 14px 4px"}}>
                            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:8,marginBottom:8}}>
                              <div style={{flex:1}}>
                                <div style={{fontSize:15,fontWeight:700,marginBottom:2}}>{ex.name}</div>
                                <div style={{fontSize:11,color:"rgba(255,255,255,0.38)"}}>{ex.muscles}</div>
                              </div>
                              <span style={{background:`${diffColor(ex.difficulty)}18`,border:`1px solid ${diffColor(ex.difficulty)}40`,borderRadius:8,padding:"3px 10px",fontSize:11,color:diffColor(ex.difficulty),fontWeight:700,flexShrink:0}}>{ex.difficulty}</span>
                            </div>
                            <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
                              {[{l:"Sets",v:ex.sets,c:rt.color},{l:"Reps",v:ex.reps,c:"#f1f5f9"},{l:"Rest",v:ex.rest,c:"#38bdf8"}].map(s=>(
                                <div key={s.l} style={{background:"rgba(255,255,255,0.05)",borderRadius:8,padding:"5px 10px",minWidth:52}}>
                                  <div style={{fontSize:9,color:"rgba(255,255,255,0.3)",textAlign:"center"}}>{s.l}</div>
                                  <div style={{fontSize:13,fontWeight:700,color:s.c,textAlign:"center"}}>{s.v}</div>
                                </div>
                              ))}
                            </div>
                            <div style={{background:"rgba(255,255,255,0.03)",borderRadius:8,padding:"8px 10px",fontSize:12,color:"rgba(255,255,255,0.5)",lineHeight:1.5}}>
                              <span style={{color:rt.color,fontWeight:700}}>Form: </span>{ex.form}
                            </div>
                          </Card>
                        ))}
                      </div>

                      {/* Cooldown */}
                      <div style={{background:"rgba(129,140,248,0.08)",border:"1px solid rgba(129,140,248,0.15)",borderRadius:12,padding:"12px 14px"}}>
                        <div style={{fontSize:10,fontWeight:700,color:"#818cf8",letterSpacing:"0.1em",marginBottom:4}}>COOL DOWN</div>
                        <div style={{fontSize:13,color:"rgba(255,255,255,0.58)",lineHeight:1.6}}>{day.cooldown}</div>
                      </div>
                    </div>
                  );
                })()}

                {/* Tips & progression */}
                <Card>
                  <SectionTitle>Pro Tips</SectionTitle>
                  {(rt.tips||[]).map((t,i)=>(
                    <div key={i} style={{display:"flex",gap:10,padding:"7px 0",borderBottom:i<rt.tips.length-1?"1px solid rgba(255,255,255,0.05)":"none"}}>
                      <span style={{background:`${rt.color}22`,color:rt.color,width:22,height:22,borderRadius:6,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,flexShrink:0}}>{i+1}</span>
                      <span style={{fontSize:13,color:"rgba(255,255,255,0.6)",lineHeight:1.55}}>{t}</span>
                    </div>
                  ))}
                  {rt.progressionPlan&&(
                    <div style={{marginTop:12,background:`${rt.color}0a`,borderRadius:10,padding:"10px 12px",border:`1px solid ${rt.color}20`}}>
                      <div style={{fontSize:10,color:rt.color,fontWeight:700,letterSpacing:"0.1em",marginBottom:4}}>WEEKLY PROGRESSION</div>
                      <div style={{fontSize:13,color:"rgba(255,255,255,0.58)",lineHeight:1.6}}>{rt.progressionPlan}</div>
                    </div>
                  )}
                </Card>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   MEAL PLAN (7-day plan generator — unchanged core)
════════════════════════════════════════════════════════════ */
function MealPlanGenerator({ goals }) {
  const [profile, setProfile] = useState({ age:"", gender:"", weight:"", height:"", goal:"lose fat", diet:"no restrictions", allergies:"", activity:"moderate", cuisine:"any" });
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeDay, setActiveDay] = useState(0);
  const [bodyImage, setBodyImage] = useState(null);
  const fileRef = useRef();

  const handleBodyImage = (e) => {
    const f = e.target.files[0]; if(!f) return;
    const r = new FileReader();
    r.onload = () => setBodyImage({base64:r.result.split(",")[1],mime:f.type,preview:r.result});
    r.readAsDataURL(f);
  };

  const generate = async () => {
    setLoading(true); setError(""); setPlan(null);
    try {
      const userContent = [];
      if(bodyImage) userContent.push({type:"image",source:{type:"base64",media_type:bodyImage.mime,data:bodyImage.base64}});
      userContent.push({type:"text",text:`Create a 7-day meal plan. Stats: Age ${profile.age||"unknown"}, Gender: ${profile.gender||"unknown"}, Weight: ${profile.weight||"unknown"}, Height: ${profile.height||"unknown"}, Goal: ${profile.goal}, Diet: ${profile.diet}, Allergies: ${profile.allergies||"none"}, Activity: ${profile.activity}, Cuisine: ${profile.cuisine}. Targets: ~${goals.calories} kcal, ${goals.protein}g protein, ${goals.carbs}g carbs, ${goals.fat}g fat.${bodyImage?" Body photo included.":""}

JSON only (no markdown):
{"overview":"1-2 sentences","bodyNotes":"1 sentence","days":[{"day":"Monday","totalCalories":2100,"meals":[{"type":"Breakfast","name":"name","description":"desc","calories":400,"protein":30,"carbs":45,"fat":12,"recipe":"2-3 step recipe"},{"type":"Lunch","name":"name","description":"desc","calories":550,"protein":40,"carbs":55,"fat":15,"recipe":"..."},{"type":"Snack","name":"name","description":"desc","calories":200,"protein":15,"carbs":20,"fat":5,"recipe":"..."},{"type":"Dinner","name":"name","description":"desc","calories":650,"protein":45,"carbs":60,"fat":20,"recipe":"..."}]}],"shoppingList":["item1","item2","item3","item4","item5","item6","item7","item8"],"nutritionTips":["tip1","tip2","tip3"]}`});
      const raw = await callClaude([{role:"user",content:userContent}], "Expert nutritionist. Return valid JSON only.");
      const clean = raw.replace(/```json|```/g,"").trim();
      setPlan(JSON.parse(clean)); setActiveDay(0);
    } catch(e) {
      setError("Failed — please try again."); console.error(e);
    }
    setLoading(false);
  };

  const mealColors = { Breakfast:"#fbbf24", Lunch:"#22c55e", Snack:"#38bdf8", Dinner:"#a78bfa" };

  return (
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <Card>
        <SectionTitle>Profile</SectionTitle>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:10,marginBottom:12}}>
          {[{k:"age",p:"Age"},{k:"gender",p:"Gender"},{k:"weight",p:"Weight"},{k:"height",p:"Height"},{k:"allergies",p:"Allergies / avoid"}].map(f=>(
            <input key={f.k} value={profile[f.k]} onChange={e=>setProfile(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}
              style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}/>
          ))}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:10}}>
          {[
            {k:"goal",opts:["lose fat","build muscle","body recomposition","improve endurance","maintain","athletic performance"]},
            {k:"diet",opts:["no restrictions","vegetarian","vegan","keto","paleo","mediterranean","gluten-free","dairy-free","halal","kosher"]},
            {k:"activity",opts:["sedentary","light","moderate","very active","athlete"]},
            {k:"cuisine",opts:["any","american","italian","asian","mexican","mediterranean","indian","japanese","middle eastern","greek"]},
          ].map(f=>(
            <select key={f.k} value={profile[f.k]} onChange={e=>setProfile(p=>({...p,[f.k]:e.target.value}))}
              style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
              {f.opts.map(o=><option key={o} value={o}>{o}</option>)}
            </select>
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Body Photo (optional)</SectionTitle>
        <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
          <div onClick={()=>fileRef.current.click()} style={{flex:1,minWidth:160,border:"2px dashed rgba(56,189,248,0.28)",borderRadius:12,padding:"14px",textAlign:"center",cursor:"pointer",background:"rgba(56,189,248,0.03)"}}>
            <div style={{fontSize:22,marginBottom:3}}>📷</div>
            <div style={{fontSize:12,color:"rgba(255,255,255,0.4)"}}>{bodyImage?"Change photo":"Upload for body-tailored advice"}</div>
            <input ref={fileRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleBodyImage}/>
          </div>
          {bodyImage&&(
            <div style={{position:"relative"}}>
              <img src={bodyImage.preview} alt="body" style={{width:70,height:88,objectFit:"cover",borderRadius:10,border:"1px solid rgba(56,189,248,0.3)"}}/>
              <button onClick={()=>setBodyImage(null)} style={{position:"absolute",top:4,right:4,width:18,height:18,borderRadius:"50%",border:"none",background:"rgba(239,68,68,0.85)",color:"#fff",cursor:"pointer",fontSize:11,display:"flex",alignItems:"center",justifyContent:"center"}}>×</button>
            </div>
          )}
        </div>
      </Card>
      <div style={{background:"rgba(255,255,255,0.03)",borderRadius:10,padding:"10px 14px",fontSize:12,color:"rgba(255,255,255,0.33)",border:"1px solid rgba(255,255,255,0.06)"}}>
        Targets: <span style={{color:"#f97316",fontWeight:700}}>{goals.calories} kcal</span> · <span style={{color:"#a78bfa",fontWeight:700}}>{goals.protein}g P</span> · <span style={{color:"#fbbf24",fontWeight:700}}>{goals.carbs}g C</span> · <span style={{color:"#38bdf8",fontWeight:700}}>{goals.fat}g F</span>
      </div>
      <button onClick={generate} disabled={loading}
        style={{background:loading?"rgba(255,255,255,0.05)":"linear-gradient(135deg,#0ea5e9,#22c55e)",border:"none",borderRadius:14,padding:"13px",color:loading?"rgba(255,255,255,0.25)":"#fff",cursor:loading?"not-allowed":"pointer",fontSize:14,fontWeight:700}}>
        {loading?"Generating…":"✦ Generate My 7-Day Meal Plan"}
      </button>
      {error&&<ErrBox msg={error}/>}
      {loading&&<Spinner text="Building your personalised meal plan…"/>}
      {plan&&!loading&&(
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          <Card style={{borderColor:"rgba(34,197,94,0.2)",background:"rgba(34,197,94,0.05)"}}>
            <div style={{fontSize:14,color:"rgba(255,255,255,0.68)",lineHeight:1.75,marginBottom:6}}>{plan.overview}</div>
            {plan.bodyNotes&&<div style={{fontSize:13,color:"rgba(56,189,248,0.72)",fontStyle:"italic"}}>{plan.bodyNotes}</div>}
          </Card>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {(plan.days||[]).map((d,i)=>(
              <button key={i} onClick={()=>setActiveDay(i)}
                style={{padding:"5px 12px",borderRadius:9,border:"1px solid",borderColor:activeDay===i?"#22c55e":"rgba(255,255,255,0.1)",background:activeDay===i?"rgba(34,197,94,0.14)":"transparent",color:activeDay===i?"#22c55e":"rgba(255,255,255,0.4)",cursor:"pointer",fontSize:12,fontWeight:600}}>
                {d.day}
              </button>
            ))}
          </div>
          {plan.days?.[activeDay]&&(
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{fontWeight:800,fontSize:17}}>{plan.days[activeDay].day}</div>
                <div style={{fontSize:13,color:"rgba(255,255,255,0.4)"}}>~<span style={{color:"#f97316",fontWeight:700}}>{plan.days[activeDay].totalCalories}</span> kcal</div>
              </div>
              {(plan.days[activeDay].meals||[]).map((m,i)=>(
                <Card key={i} style={{borderLeft:`3px solid ${mealColors[m.type]||"#a78bfa"}`,borderRadius:"4px 16px 16px 4px",paddingLeft:18}}>
                  <div style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:8,marginBottom:8}}>
                    <div>
                      <div style={{fontSize:10,fontWeight:700,color:mealColors[m.type]||"#a78bfa",textTransform:"uppercase",marginBottom:2}}>{m.type}</div>
                      <div style={{fontSize:15,fontWeight:700}}>{m.name}</div>
                      <div style={{fontSize:12,color:"rgba(255,255,255,0.42)",marginTop:2}}>{m.description}</div>
                    </div>
                    <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                      {[{l:"kcal",v:m.calories,c:"#f97316"},{l:"P",v:`${m.protein}g`,c:"#a78bfa"},{l:"C",v:`${m.carbs}g`,c:"#fbbf24"},{l:"F",v:`${m.fat}g`,c:"#38bdf8"}].map(n=>(
                        <div key={n.l} style={{background:"rgba(255,255,255,0.05)",borderRadius:7,padding:"4px 7px",textAlign:"center"}}>
                          <div style={{fontSize:9,color:"rgba(255,255,255,0.3)"}}>{n.l}</div>
                          <div style={{fontSize:12,fontWeight:700,color:n.c}}>{n.v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <details>
                    <summary style={{cursor:"pointer",fontSize:12,color:"rgba(255,255,255,0.35)",userSelect:"none",listStyle:"none"}}>📋 Recipe ▸</summary>
                    <div style={{marginTop:8,fontSize:13,color:"rgba(255,255,255,0.55)",lineHeight:1.7,padding:"8px 10px",background:"rgba(255,255,255,0.03)",borderRadius:8}}>{m.recipe}</div>
                  </details>
                </Card>
              ))}
            </div>
          )}
          <Card>
            <SectionTitle>Shopping List</SectionTitle>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:8}}>
              {(plan.shoppingList||[]).map((item,i)=>(
                <div key={i} style={{display:"flex",gap:7,alignItems:"center",background:"rgba(255,255,255,0.04)",borderRadius:8,padding:"7px 10px",fontSize:13,color:"rgba(255,255,255,0.6)"}}>
                  <span style={{color:"#22c55e",fontWeight:700}}>✓</span>{item}
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <SectionTitle>Nutrition Tips</SectionTitle>
            {(plan.nutritionTips||[]).map((t,i)=>(
              <div key={i} style={{display:"flex",gap:10,padding:"7px 0",borderBottom:i<plan.nutritionTips.length-1?"1px solid rgba(255,255,255,0.05)":"none"}}>
                <span style={{color:"#38bdf8",fontWeight:700,flexShrink:0}}>{i+1}.</span>
                <span style={{fontSize:13,color:"rgba(255,255,255,0.56)",lineHeight:1.6}}>{t}</span>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   MEAL PLAN TAB WRAPPER — sub-tabs
════════════════════════════════════════════════════════════ */
function MealPlan({ goals }) {
  const [subTab, setSubTab] = useState("plan");
  const subTabs = [
    { id:"plan", label:"7-Day Plan", emoji:"🗓️" },
    { id:"analyze", label:"Food Analyzer", emoji:"🔬" },
    { id:"workout", label:"Workout Routines", emoji:"💪" },
  ];
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div>
        <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Meal Plan & Training</div>
        <div style={{fontSize:13,color:"rgba(255,255,255,0.35)",marginTop:4}}>AI-powered nutrition, food analysis & workout routines</div>
      </div>

      {/* Sub-tab bar */}
      <div style={{display:"flex",gap:6,background:"rgba(255,255,255,0.03)",borderRadius:16,padding:5,border:"1px solid rgba(255,255,255,0.07)"}}>
        {subTabs.map(t=>(
          <button key={t.id} onClick={()=>setSubTab(t.id)}
            style={{flex:1,padding:"9px 6px",borderRadius:12,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,transition:"all 0.2s",
              background:subTab===t.id?"rgba(167,139,250,0.18)":"transparent",
              color:subTab===t.id?"#a78bfa":"rgba(255,255,255,0.38)"}}>
            <div style={{fontSize:16,marginBottom:2}}>{t.emoji}</div>
            {t.label}
          </button>
        ))}
      </div>

      {subTab==="plan"    && <MealPlanGenerator goals={goals}/>}
      {subTab==="analyze" && <FoodAnalyzer goals={goals}/>}
      {subTab==="workout" && <WorkoutRoutines/>}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   BODY AI TAB
════════════════════════════════════════════════════════════ */
function BodyAI() {
  const [images, setImages] = useState([]);
  const [stats, setStats] = useState({ age:"", gender:"", height:"", weight:"", goal:"lose fat", activity:"moderate" });
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef();

  const handleFiles = (e) => {
    const files = Array.from(e.target.files).slice(0,3);
    Promise.all(files.map(f=>new Promise((res,rej)=>{
      const r=new FileReader();
      r.onload=()=>res({base64:r.result.split(",")[1],mime:f.type,preview:r.result});
      r.onerror=rej; r.readAsDataURL(f);
    }))).then(imgs=>setImages(prev=>[...prev,...imgs].slice(0,3)));
  };

  const analyze = async () => {
    setLoading(true); setError(""); setAnalysis(null);
    try {
      const userContent = [];
      images.forEach(img=>userContent.push({type:"image",source:{type:"base64",media_type:img.mime,data:img.base64}}));
      userContent.push({type:"text",text:`Analyze my physique. Age ${stats.age||"unknown"}, Gender: ${stats.gender||"unspecified"}, Height: ${stats.height||"unknown"}, Weight: ${stats.weight||"unknown"}, Goal: ${stats.goal}, Activity: ${stats.activity}.\n\nJSON only:\n{"bodyAssessment":"2-3 sentence honest assessment","bodyType":"e.g. Ectomorph","strengths":["s1","s2","s3"],"improvements":["i1","i2","i3"],"workoutPlan":{"overview":"sentence","days":[{"day":"Monday","focus":"focus","exercises":[{"name":"Ex","sets":"3","reps":"10","notes":"tip"}]},{"day":"Tuesday","focus":"focus","exercises":[{"name":"Ex","sets":"3","reps":"12","notes":"tip"}]},{"day":"Wednesday","focus":"Rest","exercises":[]},{"day":"Thursday","focus":"focus","exercises":[{"name":"Ex","sets":"4","reps":"8","notes":"tip"}]},{"day":"Friday","focus":"focus","exercises":[{"name":"Ex","sets":"3","reps":"12","notes":"tip"}]},{"day":"Saturday","focus":"Cardio","exercises":[{"name":"Ex","sets":"1","reps":"30 min","notes":"tip"}]},{"day":"Sunday","focus":"Rest","exercises":[]}]},"keyTips":["t1","t2","t3","t4"],"timelineExpectation":"sentence"}`});
      const raw = await callClaude([{role:"user",content:userContent}], "Expert personal trainer. Return valid JSON only.");
      const clean = raw.replace(/```json|```/g,"").trim();
      setAnalysis(JSON.parse(clean));
    } catch(e) { setError("Analysis failed — upload clear photos and try again."); console.error(e); }
    setLoading(false);
  };

  const dayColors=["#a78bfa","#f97316","#38bdf8","#818cf8","#22c55e","#fbbf24","#64748b"];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div>
        <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Body AI Analysis</div>
        <div style={{fontSize:13,color:"rgba(255,255,255,0.35)",marginTop:4}}>Upload photos → personalised workout plan</div>
      </div>
      <Card>
        <SectionTitle>Your Stats</SectionTitle>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:10}}>
          {[{k:"age",p:"Age"},{k:"height",p:'Height'},{k:"weight",p:"Weight"},{k:"gender",p:"Gender"}].map(f=>(
            <input key={f.k} value={stats[f.k]} onChange={e=>setStats(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}
              style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}/>
          ))}
          <select value={stats.goal} onChange={e=>setStats(p=>({...p,goal:e.target.value}))}
            style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
            {["lose fat","build muscle","body recomposition","improve endurance","maintain","athletic performance"].map(g=><option key={g} value={g}>{g}</option>)}
          </select>
          <select value={stats.activity} onChange={e=>setStats(p=>({...p,activity:e.target.value}))}
            style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:13,outline:"none",fontFamily:"inherit"}}>
            {["sedentary","light","moderate","very active","athlete"].map(a=><option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      </Card>
      <Card>
        <SectionTitle>Upload Photos (up to 3)</SectionTitle>
        <div onClick={()=>fileRef.current.click()} style={{border:"2px dashed rgba(167,139,250,0.3)",borderRadius:16,padding:"26px 20px",textAlign:"center",cursor:"pointer",background:"rgba(167,139,250,0.03)"}}>
          <div style={{fontSize:32,marginBottom:8}}>📸</div>
          <div style={{fontWeight:600,color:"rgba(255,255,255,0.55)",fontSize:14}}>Tap to upload</div>
          <div style={{fontSize:12,color:"rgba(255,255,255,0.28)",marginTop:4}}>Front, side & back recommended</div>
          <input ref={fileRef} type="file" accept="image/*" multiple style={{display:"none"}} onChange={handleFiles}/>
        </div>
        {images.length>0&&(
          <div style={{display:"flex",gap:10,marginTop:14,flexWrap:"wrap"}}>
            {images.map((img,i)=>(
              <div key={i} style={{position:"relative"}}>
                <img src={img.preview} alt={`upload ${i+1}`} style={{width:88,height:108,objectFit:"cover",borderRadius:12,border:"1px solid rgba(167,139,250,0.3)"}}/>
                <button onClick={()=>setImages(imgs=>imgs.filter((_,idx)=>idx!==i))} style={{position:"absolute",top:4,right:4,width:18,height:18,borderRadius:"50%",border:"none",background:"rgba(239,68,68,0.85)",color:"#fff",cursor:"pointer",fontSize:11,display:"flex",alignItems:"center",justifyContent:"center"}}>×</button>
              </div>
            ))}
          </div>
        )}
      </Card>
      <button onClick={analyze} disabled={loading||images.length===0}
        style={{background:images.length===0?"rgba(255,255,255,0.05)":"linear-gradient(135deg,#7c3aed,#a78bfa)",border:"none",borderRadius:14,padding:"14px",color:images.length===0?"rgba(255,255,255,0.25)":"#fff",cursor:images.length===0?"not-allowed":"pointer",fontSize:15,fontWeight:700}}>
        {loading?"Analyzing…":"✦ Analyze & Generate Plan"}
      </button>
      {error&&<ErrBox msg={error}/>}
      {loading&&<Spinner/>}
      {analysis&&!loading&&(
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <Card style={{borderColor:"rgba(167,139,250,0.25)",background:"rgba(124,58,237,0.07)"}}>
            <SectionTitle>Body Assessment</SectionTitle>
            <div style={{fontSize:14,color:"rgba(255,255,255,0.72)",lineHeight:1.75,marginBottom:10}}>{analysis.bodyAssessment}</div>
            <span style={{background:"rgba(167,139,250,0.2)",borderRadius:8,padding:"4px 12px",fontSize:12,color:"#a78bfa",fontWeight:700}}>{analysis.bodyType}</span>
          </Card>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <Card>
              <SectionTitle>✓ Strengths</SectionTitle>
              {(analysis.strengths||[]).map((s,i)=>(
                <div key={i} style={{display:"flex",gap:8,marginBottom:8}}>
                  <span style={{color:"#22c55e",flexShrink:0}}>●</span>
                  <span style={{fontSize:13,color:"rgba(255,255,255,0.62)",lineHeight:1.55}}>{s}</span>
                </div>
              ))}
            </Card>
            <Card>
              <SectionTitle>◎ Improve</SectionTitle>
              {(analysis.improvements||[]).map((s,i)=>(
                <div key={i} style={{display:"flex",gap:8,marginBottom:8}}>
                  <span style={{color:"#f97316",flexShrink:0}}>◎</span>
                  <span style={{fontSize:13,color:"rgba(255,255,255,0.62)",lineHeight:1.55}}>{s}</span>
                </div>
              ))}
            </Card>
          </div>
          <Card>
            <SectionTitle>7-Day Workout Plan</SectionTitle>
            <div style={{fontSize:13,color:"rgba(255,255,255,0.45)",marginBottom:14}}>{analysis.workoutPlan?.overview}</div>
            {(analysis.workoutPlan?.days||[]).map((d,i)=>(
              <div key={i} style={{background:"rgba(255,255,255,0.025)",borderRadius:13,overflow:"hidden",border:"1px solid rgba(255,255,255,0.06)",marginBottom:8}}>
                <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderBottom:d.exercises?.length?"1px solid rgba(255,255,255,0.05)":"none"}}>
                  <div style={{width:8,height:8,borderRadius:"50%",background:dayColors[i]}}/>
                  <span style={{fontWeight:700,fontSize:14}}>{d.day}</span>
                  <span style={{fontSize:12,color:"rgba(255,255,255,0.38)",marginLeft:4}}>{d.focus}</span>
                </div>
                {d.exercises?.length>0&&(
                  <div style={{padding:"8px 14px 10px"}}>
                    {d.exercises.map((ex,j)=>(
                      <div key={j} style={{display:"grid",gridTemplateColumns:"1fr 50px 58px",gap:8,padding:"6px 0",borderBottom:j<d.exercises.length-1?"1px solid rgba(255,255,255,0.04)":"none"}}>
                        <div>
                          <div style={{fontSize:13,fontWeight:600}}>{ex.name}</div>
                          {ex.notes&&<div style={{fontSize:11,color:"rgba(255,255,255,0.32)"}}>{ex.notes}</div>}
                        </div>
                        <div style={{textAlign:"center",background:"rgba(255,255,255,0.06)",borderRadius:6,padding:"3px 0"}}>
                          <div style={{fontSize:9,color:"rgba(255,255,255,0.3)"}}>Sets</div>
                          <div style={{fontSize:13,fontWeight:700,color:dayColors[i]}}>{ex.sets}</div>
                        </div>
                        <div style={{textAlign:"center",background:"rgba(255,255,255,0.06)",borderRadius:6,padding:"3px 0"}}>
                          <div style={{fontSize:9,color:"rgba(255,255,255,0.3)"}}>Reps</div>
                          <div style={{fontSize:12,fontWeight:700}}>{ex.reps}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </Card>
          <Card>
            <SectionTitle>Key Tips</SectionTitle>
            {(analysis.keyTips||[]).map((t,i)=>(
              <div key={i} style={{display:"flex",gap:10,padding:"7px 0",borderBottom:i<analysis.keyTips.length-1?"1px solid rgba(255,255,255,0.05)":"none"}}>
                <span style={{background:"rgba(167,139,250,0.18)",color:"#a78bfa",width:22,height:22,borderRadius:6,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,flexShrink:0}}>{i+1}</span>
                <span style={{fontSize:13,color:"rgba(255,255,255,0.62)",lineHeight:1.6}}>{t}</span>
              </div>
            ))}
          </Card>
          <Card style={{borderColor:"rgba(34,197,94,0.2)",background:"rgba(34,197,94,0.05)"}}>
            <SectionTitle>Timeline</SectionTitle>
            <div style={{fontSize:14,color:"rgba(255,255,255,0.68)",lineHeight:1.7}}>{analysis.timelineExpectation}</div>
          </Card>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   REMAINING STANDARD SECTIONS
════════════════════════════════════════════════════════════ */
function Dashboard({ today, goals, updateToday }) {
  const score=(()=>{const c=[today.calories>=goals.calories*0.8&&today.calories<=goals.calories*1.1,today.protein>=goals.protein*0.9,today.water>=goals.water,today.sleep>=goals.sleep*0.9,today.steps>=goals.steps*0.8,today.mood>=3,today.social.length>0];return Math.round(c.filter(Boolean).length/c.length*100);})();
  const sc=score>=80?"#22c55e":score>=50?"#eab308":"#ef4444";
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",flexWrap:"wrap",gap:12}}>
        <div>
          <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Today's Overview</div>
          <div style={{color:"rgba(255,255,255,0.35)",fontSize:13,marginTop:3}}>{new Date().toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})}</div>
        </div>
        <div style={{textAlign:"center"}}><div style={{fontSize:11,color:"rgba(255,255,255,0.35)",marginBottom:3}}>DAY SCORE</div><div style={{fontSize:32,fontWeight:900,color:sc,letterSpacing:"-0.04em"}}>{score}<span style={{fontSize:14}}>%</span></div></div>
      </div>
      <Card>
        <SectionTitle>At a Glance</SectionTitle>
        <div style={{display:"flex",flexWrap:"wrap",gap:8,justifyContent:"space-around"}}>
          <Ring value={today.calories} max={goals.calories} color="#f97316" label={today.calories} sublabel="kcal"/>
          <Ring value={today.protein} max={goals.protein} color="#a78bfa" label={`${today.protein}g`} sublabel="protein"/>
          <Ring value={today.water} max={goals.water} color="#38bdf8" label={today.water} sublabel="glasses"/>
          <Ring value={today.sleep} max={goals.sleep} color="#818cf8" label={`${today.sleep}h`} sublabel="sleep"/>
          <Ring value={today.steps} max={goals.steps} color="#22c55e" label={today.steps>=1000?`${(today.steps/1000).toFixed(1)}k`:today.steps} sublabel="steps"/>
        </div>
      </Card>
      <Card>
        <SectionTitle>Macros</SectionTitle>
        {[{l:"Protein",v:today.protein,m:goals.protein,c:"#a78bfa",u:"g"},{l:"Carbs",v:today.carbs,m:goals.carbs,c:"#f97316",u:"g"},{l:"Fat",v:today.fat,m:goals.fat,c:"#fbbf24",u:"g"}].map(x=>(
          <div key={x.l} style={{marginBottom:10}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:5,fontSize:13}}>
              <span style={{color:"rgba(255,255,255,0.6)"}}>{x.l}</span>
              <span style={{fontWeight:600}}>{x.v}<span style={{color:"rgba(255,255,255,0.3)"}}>/{x.m}{x.u}</span></span>
            </div>
            <ProgressBar value={x.v} max={x.m} color={x.c}/>
          </div>
        ))}
      </Card>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12}}>
        {[{l:"Mood",v:moodLabels[today.mood]||"—",c:moodColors[today.mood]||"#888"},{l:"Sleep Quality",v:"★".repeat(today.sleepQuality)+"☆".repeat(5-today.sleepQuality),c:"#818cf8"},{l:"Social Events",v:today.social.length,c:"#34d399"},{l:"Meals Logged",v:today.meals.length,c:"#f97316"}].map(s=>(
          <Card key={s.l} style={{padding:14}}>
            <div style={{fontSize:11,color:"rgba(255,255,255,0.35)",marginBottom:6,fontWeight:600,letterSpacing:"0.08em",textTransform:"uppercase"}}>{s.l}</div>
            <div style={{fontSize:20,fontWeight:800,color:s.c}}>{s.v}</div>
          </Card>
        ))}
      </div>
      <Card>
        <SectionTitle>Quick Log</SectionTitle>
        <div style={{display:"flex",flexWrap:"wrap",gap:16,marginBottom:14}}>
          <div style={{flex:1,minWidth:140}}><div style={{fontSize:12,color:"rgba(255,255,255,0.4)",marginBottom:6}}>Steps</div><Stepper value={today.steps} onChange={v=>updateToday({steps:v})} step={500} max={50000}/></div>
          <div style={{flex:1,minWidth:140}}>
            <div style={{fontSize:12,color:"rgba(255,255,255,0.4)",marginBottom:6}}>Mood</div>
            <div style={{display:"flex",gap:6}}>{[1,2,3,4,5].map(m=>(<button key={m} onClick={()=>updateToday({mood:m})} style={{flex:1,padding:"6px 0",borderRadius:8,border:"1px solid",borderColor:today.mood===m?moodColors[m]:"rgba(255,255,255,0.1)",background:today.mood===m?`${moodColors[m]}22`:"transparent",color:today.mood===m?moodColors[m]:"rgba(255,255,255,0.4)",cursor:"pointer",fontSize:12,fontWeight:600}}>{m}</button>))}</div>
          </div>
        </div>
        <textarea value={today.notes} onChange={e=>updateToday({notes:e.target.value})} placeholder="How's your day going…"
          style={{width:"100%",background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:12,padding:"10px 12px",color:"#f1f5f9",fontSize:13,resize:"vertical",minHeight:60,boxSizing:"border-box",outline:"none",fontFamily:"inherit"}}/>
      </Card>
    </div>
  );
}

function Nutrition({ today, goals, updateToday }) {
  const [mi, setMi] = useState({name:"",cal:"",protein:"",carbs:"",fat:""});
  const addMeal=()=>{
    if(!mi.name)return;
    const m={name:mi.name,cal:+mi.cal||0,protein:+mi.protein||0,carbs:+mi.carbs||0,fat:+mi.fat||0};
    updateToday({meals:[...today.meals,m],calories:today.calories+m.cal,protein:today.protein+m.protein,carbs:today.carbs+m.carbs,fat:today.fat+m.fat});
    setMi({name:"",cal:"",protein:"",carbs:"",fat:""});
  };
  const removeMeal=(i)=>{const m=today.meals[i];updateToday({meals:today.meals.filter((_,idx)=>idx!==i),calories:Math.max(0,today.calories-m.cal),protein:Math.max(0,today.protein-m.protein),carbs:Math.max(0,today.carbs-m.carbs),fat:Math.max(0,today.fat-m.fat)});};
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Nutrition</div>
      <Card>
        <SectionTitle>Calories</SectionTitle>
        <div style={{display:"flex",alignItems:"center",gap:20,flexWrap:"wrap"}}>
          <Ring value={today.calories} max={goals.calories} size={100} color="#f97316" label={today.calories} sublabel="kcal"/>
          <div style={{flex:1}}><div style={{fontSize:13,color:"rgba(255,255,255,0.4)",marginBottom:4}}>Goal: {goals.calories} · Remaining: <span style={{color:"#f97316",fontWeight:700}}>{Math.max(0,goals.calories-today.calories)}</span></div><div style={{marginTop:10}}><Stepper value={today.calories} onChange={v=>updateToday({calories:v})} step={50} max={6000}/></div></div>
        </div>
      </Card>
      <Card>
        <SectionTitle>Macros</SectionTitle>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
          {[{k:"protein",l:"Protein",c:"#a78bfa",m:goals.protein},{k:"carbs",l:"Carbs",c:"#f97316",m:goals.carbs},{k:"fat",l:"Fat",c:"#fbbf24",m:goals.fat}].map(x=>(
            <div key={x.k} style={{textAlign:"center"}}>
              <Ring value={today[x.k]} max={x.m} size={70} stroke={6} color={x.c} label={`${today[x.k]}g`} sublabel={x.l}/>
              <Stepper value={today[x.k]} onChange={v=>updateToday({[x.k]:v})} step={5} max={500} unit="g"/>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Log a Meal</SectionTitle>
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          <input value={mi.name} onChange={e=>setMi(p=>({...p,name:e.target.value}))} placeholder="Meal name…" style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:14,outline:"none",fontFamily:"inherit"}}/>
          <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
            {["cal","protein","carbs","fat"].map(f=>(
              <input key={f} value={mi[f]} onChange={e=>setMi(p=>({...p,[f]:e.target.value}))} placeholder={f==="cal"?"kcal":f+" g"} type="number" style={{background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,padding:"8px",color:"#f1f5f9",fontSize:12,outline:"none",fontFamily:"inherit",textAlign:"center"}}/>
            ))}
          </div>
          <button onClick={addMeal} style={{background:"rgba(167,139,250,0.2)",border:"1px solid rgba(167,139,250,0.3)",color:"#a78bfa",borderRadius:10,padding:"10px",cursor:"pointer",fontSize:14,fontWeight:600}}>+ Add Meal</button>
        </div>
      </Card>
      {today.meals.length>0&&(
        <Card>
          <SectionTitle>Today's Meals</SectionTitle>
          {today.meals.map((m,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",justifyContent:"space-between",background:"rgba(255,255,255,0.04)",borderRadius:10,padding:"10px 14px",marginBottom:8}}>
              <div><div style={{fontWeight:600,fontSize:14}}>{m.name}</div><div style={{fontSize:12,color:"rgba(255,255,255,0.4)",marginTop:2}}>{m.cal} kcal · P:{m.protein}g · C:{m.carbs}g · F:{m.fat}g</div></div>
              <button onClick={()=>removeMeal(i)} style={{background:"rgba(239,68,68,0.15)",border:"none",color:"#ef4444",borderRadius:8,padding:"4px 10px",cursor:"pointer",fontSize:18}}>×</button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

function Sleep({ today, goals, updateToday, history }) {
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Sleep</div>
      <Card>
        <SectionTitle>Hours Slept</SectionTitle>
        <div style={{display:"flex",alignItems:"center",gap:24,flexWrap:"wrap"}}>
          <Ring value={today.sleep} max={goals.sleep} size={110} color="#818cf8" label={`${today.sleep}h`} sublabel="slept"/>
          <div style={{flex:1}}><div style={{fontSize:13,color:"rgba(255,255,255,0.4)",marginBottom:12}}>Goal: {goals.sleep}h</div><Stepper value={today.sleep} onChange={v=>updateToday({sleep:v})} step={0.5} max={16} unit="h"/></div>
        </div>
      </Card>
      <Card>
        <SectionTitle>Sleep Quality</SectionTitle>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {[1,2,3,4,5].map(q=>(<button key={q} onClick={()=>updateToday({sleepQuality:q})} style={{flex:1,minWidth:50,padding:"13px 0",borderRadius:12,border:"1px solid",borderColor:today.sleepQuality===q?"#818cf8":"rgba(255,255,255,0.1)",background:today.sleepQuality===q?"rgba(129,140,248,0.2)":"transparent",color:today.sleepQuality===q?"#818cf8":"rgba(255,255,255,0.4)",cursor:"pointer",fontSize:13,fontWeight:700}}>{"★".repeat(q)}</button>))}
        </div>
        <div style={{marginTop:12,textAlign:"center",fontSize:20,fontWeight:800,color:"#818cf8"}}>{["","Poor","Fair","Good","Very Good","Excellent"][today.sleepQuality]}</div>
      </Card>
      {history.length>0&&(<Card><SectionTitle>Recent Sleep</SectionTitle>{history.slice(0,7).map((d,i)=>(<div key={i} style={{display:"flex",alignItems:"center",gap:12,marginBottom:8}}><div style={{width:80,fontSize:12,color:"rgba(255,255,255,0.4)"}}>{d.date}</div><ProgressBar value={d.sleep} max={goals.sleep+2} color="#818cf8" height={8}/><div style={{width:36,textAlign:"right",fontSize:13,fontWeight:600}}>{d.sleep}h</div></div>))}</Card>)}
    </div>
  );
}

function Water({ today, goals, updateToday }) {
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Hydration</div>
      <Card>
        <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:20}}>
          <Ring value={today.water} max={goals.water} size={150} stroke={12} color="#38bdf8" label={today.water} sublabel={`/ ${goals.water} glasses`}/>
          <div style={{display:"flex",flexWrap:"wrap",gap:8,justifyContent:"center"}}>
            {Array.from({length:goals.water},(_,i)=>(<div key={i} onClick={()=>updateToday({water:i<today.water?today.water-1:i+1})} style={{width:42,height:54,borderRadius:10,cursor:"pointer",border:"1px solid",borderColor:i<today.water?"#38bdf8":"rgba(255,255,255,0.1)",background:i<today.water?"rgba(56,189,248,0.2)":"rgba(255,255,255,0.03)",display:"flex",alignItems:"flex-end",justifyContent:"center",paddingBottom:5,transition:"all 0.2s",fontSize:18}}>{i<today.water?"💧":"○"}</div>))}
          </div>
          <div style={{display:"flex",gap:12}}>
            <button onClick={()=>updateToday({water:Math.max(0,today.water-1)})} style={{background:"rgba(255,255,255,0.06)",border:"none",borderRadius:12,padding:"10px 22px",color:"#f1f5f9",cursor:"pointer",fontSize:20}}>−</button>
            <button onClick={()=>updateToday({water:Math.min(20,today.water+1)})} style={{background:"rgba(56,189,248,0.2)",border:"1px solid rgba(56,189,248,0.4)",borderRadius:12,padding:"10px 22px",color:"#38bdf8",cursor:"pointer",fontSize:18,fontWeight:700}}>+ Glass</button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Social({ today, updateToday }) {
  const [si,setSi]=useState({person:"",activity:""});
  const add=()=>{if(!si.person)return;updateToday({social:[...today.social,{...si,time:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}]});setSi({person:"",activity:""});};
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Social Life</div>
      <Card>
        <SectionTitle>Log Interaction</SectionTitle>
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          <input value={si.person} onChange={e=>setSi(p=>({...p,person:e.target.value}))} placeholder="Person's name…" style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:14,outline:"none",fontFamily:"inherit"}}/>
          <input value={si.activity} onChange={e=>setSi(p=>({...p,activity:e.target.value}))} placeholder="Activity (optional)" style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,padding:"10px 12px",color:"#f1f5f9",fontSize:14,outline:"none",fontFamily:"inherit"}}/>
          <button onClick={add} style={{background:"rgba(52,211,153,0.15)",border:"1px solid rgba(52,211,153,0.3)",color:"#34d399",borderRadius:10,padding:"10px",cursor:"pointer",fontSize:14,fontWeight:600}}>+ Log Interaction</button>
        </div>
      </Card>
      {today.social.length>0&&(
        <Card>
          <SectionTitle>Today — {today.social.length} interaction{today.social.length!==1?"s":""}</SectionTitle>
          {today.social.map((s,i)=>(<div key={i} style={{display:"flex",alignItems:"center",gap:12,background:"rgba(52,211,153,0.06)",borderRadius:10,padding:"10px 14px",border:"1px solid rgba(52,211,153,0.1)",marginBottom:8}}><div style={{width:34,height:34,borderRadius:"50%",background:"rgba(52,211,153,0.2)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,color:"#34d399",fontWeight:700}}>{s.person[0]?.toUpperCase()}</div><div style={{flex:1}}><div style={{fontWeight:600,fontSize:14}}>{s.person}</div>{s.activity&&<div style={{fontSize:12,color:"rgba(255,255,255,0.4)"}}>{s.activity}</div>}</div><div style={{fontSize:11,color:"rgba(255,255,255,0.3)"}}>{s.time}</div></div>))}
        </Card>
      )}
    </div>
  );
}

function Goals({ goals, today }) {
  const [ge,setGe]=useState({...goals});
  const [saved,setSaved]=useState(false);
  useEffect(()=>setGe({...goals}),[]);
  const save=()=>{Object.assign(goals,ge);setSaved(true);setTimeout(()=>setSaved(false),2000);};
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>Goals</div>
      <Card>
        <SectionTitle>Daily Targets</SectionTitle>
        <div style={{display:"flex",flexDirection:"column",gap:16}}>
          {[{k:"calories",l:"Calories",u:"kcal",s:100,m:5000},{k:"protein",l:"Protein",u:"g",s:5,m:300},{k:"carbs",l:"Carbs",u:"g",s:10,m:600},{k:"fat",l:"Fat",u:"g",s:5,m:200},{k:"water",l:"Water",u:" glasses",s:1,m:20},{k:"sleep",l:"Sleep",u:" hrs",s:0.5,m:12},{k:"steps",l:"Steps",u:"",s:1000,m:30000},{k:"workoutDays",l:"Workout Days/Week",u:"",s:1,m:7}].map(g=>(
            <div key={g.k} style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
              <span style={{fontSize:14,color:"rgba(255,255,255,0.7)",minWidth:130}}>{g.l}</span>
              <Stepper value={ge[g.k]} onChange={v=>setGe(p=>({...p,[g.k]:v}))} step={g.s} max={g.m} unit={g.u}/>
            </div>
          ))}
        </div>
        <button onClick={save} style={{marginTop:20,width:"100%",background:saved?"rgba(34,197,94,0.2)":"rgba(167,139,250,0.2)",border:"1px solid",borderColor:saved?"rgba(34,197,94,0.4)":"rgba(167,139,250,0.4)",color:saved?"#22c55e":"#a78bfa",borderRadius:12,padding:"12px",cursor:"pointer",fontSize:15,fontWeight:700,transition:"all 0.3s"}}>{saved?"✓ Saved!":"Save Goals"}</button>
      </Card>
      <Card>
        <SectionTitle>Progress Today</SectionTitle>
        {[{l:"Calories",v:today.calories,m:goals.calories,c:"#f97316",u:"kcal"},{l:"Protein",v:today.protein,m:goals.protein,c:"#a78bfa",u:"g"},{l:"Water",v:today.water,m:goals.water,c:"#38bdf8",u:" gl"},{l:"Sleep",v:today.sleep,m:goals.sleep,c:"#818cf8",u:"h"},{l:"Steps",v:today.steps,m:goals.steps,c:"#22c55e",u:""}].map(g=>(
          <div key={g.l} style={{marginBottom:10}}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:4,fontSize:13}}>
              <span style={{color:"rgba(255,255,255,0.5)"}}>{g.l}</span>
              <span style={{fontWeight:700,color:g.v>=g.m?"#22c55e":"rgba(255,255,255,0.7)"}}>{g.v}{g.u}<span style={{color:"rgba(255,255,255,0.3)",fontWeight:400}}>/{g.m}{g.u}</span></span>
            </div>
            <ProgressBar value={g.v} max={g.m} color={g.c}/>
          </div>
        ))}
      </Card>
    </div>
  );
}

function History({ history, goals }) {
  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.02em"}}>History</div>
      {history.length===0?(<Card><div style={{textAlign:"center",color:"rgba(255,255,255,0.3)",padding:"30px 0"}}>No history yet — Save Day from Dashboard!</div></Card>):history.map((d,i)=>{
        const score=Math.round([d.calories>=goals.calories*0.8,d.protein>=goals.protein*0.9,d.water>=goals.water,d.sleep>=goals.sleep*0.9,d.steps>=goals.steps*0.8,d.mood>=3,(d.social?.length||0)>0].filter(Boolean).length/7*100);
        const sc=score>=80?"#22c55e":score>=50?"#eab308":"#ef4444";
        return (
          <Card key={i}>
            <div style={{display:"flex",justifyContent:"space-between",marginBottom:12,flexWrap:"wrap",gap:8}}>
              <div style={{fontWeight:700,fontSize:16}}>{new Date(d.date+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"})}</div>
              <div style={{fontSize:22,fontWeight:900,color:sc}}>{score}%</div>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(95px,1fr))",gap:8}}>
              {[{l:"Cal",v:`${d.calories}`,c:"#f97316"},{l:"Protein",v:`${d.protein}g`,c:"#a78bfa"},{l:"Water",v:`${d.water}gl`,c:"#38bdf8"},{l:"Sleep",v:`${d.sleep}h`,c:"#818cf8"},{l:"Steps",v:d.steps>=1000?`${(d.steps/1000).toFixed(1)}k`:d.steps,c:"#22c55e"},{l:"Social",v:d.social?.length||0,c:"#34d399"}].map(s=>(
                <div key={s.l} style={{background:"rgba(255,255,255,0.04)",borderRadius:10,padding:"8px 10px"}}>
                  <div style={{fontSize:10,color:"rgba(255,255,255,0.3)",marginBottom:2,textTransform:"uppercase",letterSpacing:"0.08em"}}>{s.l}</div>
                  <div style={{fontSize:15,fontWeight:700,color:s.c}}>{s.v}</div>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   ROOT APP
════════════════════════════════════════════════════════════ */
export default function App() {
  const [tab,setTab]=useState("Dashboard");
  const [today,setToday]=useState(defaultDay());
  const [goals]=useState(defaultGoals);
  const [history,setHistory]=useState([]);
  const [isMobile,setIsMobile]=useState(false);

  useEffect(()=>{const check=()=>setIsMobile(window.innerWidth<680);check();window.addEventListener("resize",check);return()=>window.removeEventListener("resize",check);},[]);
  useEffect(()=>{try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const p=JSON.parse(raw);if(p.today)setToday({...defaultDay(),...p.today});if(p.goals)Object.assign(goals,p.goals);if(p.history)setHistory(p.history);}}catch{}},[]);
  useEffect(()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify({today,goals,history}));}catch{}},[today,goals,history]);

  const updateToday=patch=>setToday(prev=>({...prev,...patch}));
  const saveDay=()=>{setHistory(prev=>[today,...prev.filter(d=>d.date!==today.date)].slice(0,60));alert("Day saved ✓");};

  const tabBtn=t=>({display:"flex",alignItems:"center",gap:7,padding:isMobile?"5px 7px":"9px 12px",borderRadius:11,border:"none",cursor:"pointer",fontSize:isMobile?9:12,fontWeight:600,whiteSpace:"nowrap",background:tab===t?"rgba(167,139,250,0.15)":"transparent",color:tab===t?"#a78bfa":"rgba(255,255,255,0.38)",transition:"all 0.15s",width:isMobile?"auto":"100%",flexShrink:0});
  const sh={today,goals,updateToday,history};

  const renderPanel=()=>{
    switch(tab){
      case "Dashboard":  return <Dashboard {...sh} saveDay={saveDay}/>;
      case "Nutrition":  return <Nutrition {...sh}/>;
      case "Sleep":      return <Sleep {...sh}/>;
      case "Water":      return <Water {...sh}/>;
      case "Social":     return <Social {...sh}/>;
      case "Body AI":    return <BodyAI/>;
      case "Meal Plan":  return <MealPlan goals={goals}/>;
      case "Goals":      return <Goals goals={goals} today={today} updateToday={updateToday}/>;
      case "History":    return <History history={history} goals={goals}/>;
      default: return null;
    }
  };

  return (
    <div style={{minHeight:"100vh",background:"#07070f",color:"#f1f5f9",fontFamily:"'DM Sans','Segoe UI',sans-serif",display:"flex",flexDirection:isMobile?"column":"row",overflow:"hidden"}}>
      <div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0,background:"radial-gradient(ellipse at 12% 12%,rgba(124,58,237,0.14) 0%,transparent 52%),radial-gradient(ellipse at 88% 88%,rgba(16,185,129,0.09) 0%,transparent 48%),radial-gradient(ellipse at 88% 12%,rgba(14,165,233,0.07) 0%,transparent 42%)"}}/>
      <div style={{width:isMobile?"100%":210,background:"rgba(8,8,18,0.92)",borderRight:isMobile?"none":"1px solid rgba(255,255,255,0.06)",borderBottom:isMobile?"1px solid rgba(255,255,255,0.06)":"none",display:"flex",flexDirection:isMobile?"row":"column",padding:isMobile?"7px 5px":"26px 10px",gap:isMobile?2:2,zIndex:20,overflowX:isMobile?"auto":"visible",flexShrink:0,backdropFilter:"blur(24px)"}}>
        {!isMobile&&(<div style={{marginBottom:18,paddingLeft:12}}><div style={{fontSize:13,fontWeight:900,letterSpacing:"0.08em",background:"linear-gradient(135deg,#a78bfa,#38bdf8)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"}}>LIFETRACK</div><div style={{fontSize:10,color:"rgba(255,255,255,0.22)",marginTop:1}}>Your daily OS</div></div>)}
        {TABS.map(t=>(<button key={t} onClick={()=>setTab(t)} style={tabBtn(t)}><span style={{fontSize:11,opacity:0.85}}>{ICONS[t]}</span><span>{t}</span></button>))}
        {!isMobile&&(<div style={{marginTop:"auto",paddingTop:16}}><button onClick={saveDay} style={{width:"100%",background:"rgba(167,139,250,0.1)",border:"1px solid rgba(167,139,250,0.22)",color:"#a78bfa",borderRadius:10,padding:"9px",cursor:"pointer",fontSize:12,fontWeight:700}}>💾 Save Day</button></div>)}
      </div>
      <div style={{flex:1,padding:isMobile?"14px 12px 30px":"30px 34px",overflowY:"auto",zIndex:1,maxWidth:920}}>
        {renderPanel()}
      </div>
    </div>
  );
}
