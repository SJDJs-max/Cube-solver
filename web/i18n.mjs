// Translate presentation text only. Move notation, form values, stored results
// and the Chinese source strings used by the application remain unchanged.
const messages = {
  'Keyhole 预解':'Keyhole pre-solves','伪对预解':'Pseudo-pair pre-solve','短插入':'Short insert',
  '按预解分组':'Group by pre-solve','已保留解法':'Saved candidates','散点图':'Pareto chart','原分段':'Original stage',
  '聚焦':'Focus','阶段聚焦高亮：回放时淡化非当前阶段块':'Stage focus: dim unrelated pieces during playback',
  '训练':'Practice','盲练':'Practice','遮住公式自行练习，点击步骤逐段揭晓':'Hide moves for blind recall; click any step to reveal',
  '复盘':'Review','复盘对比':'Review','个人解法复盘':'My solve review','我的解法复盘诊断':'My solve review','分析复盘':'Analyze solve','请在不同步骤之间换行，支持 // 备注，以及 X/x、R2 / R\'2 / R2\'、中文/全角引号、Rw\'/r、无空格输入':'Put each stage on a new line; supports // comments, X/x, R2 / R\'2 / R2\', smart quotes, Rw\'/r, and no-space moves',
  '粘贴自己的复原步骤，诊断可优化阶段并分支求解':'Paste your solve to diagnose verified optimizations and branch from any stage',
  '撤回打乱':'Undo scramble','反撤回打乱':'Redo scramble','撤回至上一次解法':'Undo to previous solution','反撤回解法':'Redo solution',
  '先归角':'Corner first','借空槽':'Use empty slot','连续入槽':'Chained insertions','提前归位':'Early realignment','末层缓存命中':'Last-layer cache hits','归位':'realign','表外候选':'Computed candidates','表内':'Library','表外':'Computed',
  '新分支':'Endgame probes','联合命中':'Joint-slot hits','淘汰分支':'Retired roots',
  '换手':'Regrips','宽层':'Wide moves','动作惩罚':'Ergonomic penalty','搜索预算已用尽，保留已找到的解法':'Search budget exhausted; discovered solutions retained',
  '新分支':'Creative branches','淘汰分支':'Retired branches','联合命中':'Joint hits',
  '语言 ▾':'Language ▾','语言':'Language','中文':'Chinese','英文':'English',
  '切换到浅色':'Switch to light mode','切换到深色':'Switch to dark mode',
  '打乱':'Scramble','解法':'Solution','清空':'Clear','复制打乱':'Copy scramble','上一条打乱':'Previous scramble','清空打乱':'Clear scramble','仅清空右侧计算结果，保留左侧参数':'Clear computed results only; keep left-side settings','已清空结果':'Results cleared',
  'WCA 随机':'Random','求解':'Solve','极限':'Extreme','暂停':'Pause','继续':'Resume','停止':'Stop',
  '搜索范围':'Search scope','求解底色':'Cross colors','全选':'Select all','转动集合':'Allowed moves','面转 / 双层 / 中层':'Face / wide / slice','转动预设':'Move presets','面转':'Face','全部':'All','播放速度':'Playback speed',
  '搜索设置':'Search settings','思考强度':'Search effort','目标':'Target','候选数量':'Result limit','求解模式':'Method','自动':'Auto',
  '约束与预解':'Limits & pre-solve','转体上限':'Rotation limit','总 HTM 上限':'Total HTM limit',
  '目标步数上限':'Target HTM limit','Cross 部分上限':'Cross HTM limit','预解段 HTM 上限':'Pre-solve HTM limit',
  '预解':'Pre-solve','模式':'Priority','HTM 优先':'HTM first','MCC 优先':'MCC first',
  '完整复原':'Full solve','Cross + 标态':'Cross + Free pair','XCross + 标态':'XCross + Free pair','XXCross + 标态':'XXCross + Free pair',
  '自动比较（Cross/XC/XXC）':'Compare Cross / XC / XXC','自动比较 ZB / CFOP，优先 ZB':'Compare ZB / CFOP; prefer ZB',
  '检查指定预解':'Check a pre-solve','预解高级选项':'Pre-solve options','预解转动限制':'Pre-solve move limit','预解转动限制（F2L / ZB 仍用全局）':'Pre-solve moves (F2L/ZB use global)','同全局':'Same as global','观察转体（如 x\' z\'）':"Inspection (e.g. x' z')",'指定预解动作':'Pre-solve moves','跨段完全抵消':'Cancelled across stages',
  '预解动作':'Pre-solve moves','检查预解':'Check pre-solve','从此预解继续':'Continue from here','CFOP 扩展公式':'CFOP extensions',
  '搜索详情':'Search details','解法底色':'Cross color','切换解法底色':'Switch cross color',
  '底色':'Cross color','暂无解法':'No solution','上一解法':'Previous solution','下一解法':'Next solution',
  '复制':'Copy','导出':'Export','复制解法':'Copy solution','导出结果':'Export results','历史最佳':'Best','查看历史最佳':'Best','返回':'Back',
  '候选解法':'Candidates','方法':'Method','备注':'Notes','等价手法':'Equivalent executions',
  '前一步':'Previous','后一步':'Next','下一步':'Next','播放':'Play','已复制':'Copied',
  '观察转体':'Inspection','无需转体':'No regrip','复制观察转体':'Copy inspection','没有找到解。':'No solution found.',
  '内部转体':'Internal rotation','顺带多解':'Extra','多组':'Multi-pair',
  '就绪':'Ready','已清空':'Cleared','点「求解」开始。':'Click Solve to start.',
  '请输入打乱并选择底色。':'Enter a scramble and select a cross color.',
  '没找到符合条件的解（可加底色、提高强度或放宽限制）。':'No solution found. Try more colors, higher effort or wider limits.',
  '搜索结束（按所选目标与动作集合；初始观察转体不计分）':'Search finished (selected target and allowed moves; initial inspection is unscored)',
  '已暂停，进度保留':'Paused; progress retained','未证明全局最优':'Global optimum not proven','未证明最优':'Optimum not proven',
  '当前最佳，未证明最优':'Current best; optimum not proven','已停止，结果未搜索完整':'Stopped; search incomplete',
  '已停止，保留当前最佳；未证明最优':'Stopped; current best retained; optimum not proven',
  '达到内存记录上限，已保留当前最佳；未证明最优':'Memory record limit reached; current best retained; optimum not proven',
  '设定的预解与宏搜索范围已完成；未证明全局最优':'Configured pre-solve and macro scope completed; global optimum not proven',
  '持续搜索初始化中':'Initializing continuous search','建立搜索任务，保留各分支进度':'Creating tasks; retaining branch progress',
  '已载入此配置的历史最佳':'Loaded historical best for this configuration',
  '0 表示不限':'0 means no length cap','0 表示不限制总步数；仍受搜索预算限制':'0 means no total length cap; search budgets still apply',
  '每种底色最多显示 50 条':'Show at most 50 results per cross color',
  '从打乱到预解结束的 HTM 上限，不含后续 F2L 和末层':'HTM limit from scramble to pre-solve completion; excludes later F2L and last layer',
  '目标完成时的 HTM 上限；仍受搜索预算限制':'HTM limit at target completion; search budgets still apply',
  '目标完成时的总 HTM 上限，包含标态插入；0 表示不限总步数，仍受搜索范围与预算限制':'Total HTM cap including the free pair insertion; 0 means no total length cap; search scope and budgets still apply',
  'U 白 · D 黄 · F 绿 · B 蓝 · R 红 · L 橙':'U white · D yellow · F green · B blue · R red · L orange',
  '多组入槽':'Multi-pair insertion','步数最优':'HTM optimal','预解步数最优已证':'Pre-solve HTM optimum proven',
  '复制失败，请检查剪贴板权限':'Copy failed; check clipboard permission',
  '请选择至少一个底色。':'Select at least one cross color.','请选择至少一个底色':'Select at least one cross color',
  '预解完成后的实际槽位':'Actual slots at pre-solve completion',
  '预解包含未勾选的转动':'Pre-solve contains a disallowed move',
  '请选择 F2L 或完整复原后继续。':'Select F2L or Full solve to continue.',
  '从指定预解继续需要使用新版搜索。':'Continuing a supplied pre-solve requires the current search engine.',
  'WCA 打乱生成器和离线打乱池均不可用。':'WCA scramble generator and offline pool are unavailable.',
  'WCA 随机状态打乱（cubing.js）':'WCA random-state scramble (cubing.js)',
  'WCA 随机状态打乱（cubing.js 离线池）':'WCA random-state scramble (cubing.js offline pool)',
  '搜索由用户停止；当前分支可能尚未完成。':'Search stopped by user; the current branch may be incomplete.',
  '动作进度；下方节点可跳转阶段':'Move progress; use markers below to jump to a stage',
  '魔方播放控制':'Cube playback','动作进度':'Move progress','阶段跳转':'Stage navigation',
  '当前最短 HTM 已证；候选采样另计':'Shortest HTM proven; alternative sampling is separate',
};
const fragments = {
  '初始观察转体不计分':'Initial inspection is unscored','未覆盖部分仍受预算限制':'Uncovered scope remains budget-limited',
  '初始搜索':'Initial search','同会话有结果时复用，否则只运行一次':'Reused within session; otherwise bootstrapped once',
  '等价预解合并':'Equivalent roots merged','有效搜索':'Active search','新增预解节点':'New root nodes','不同预解':'Distinct roots','已续解预解':'Roots continued',
  '完成续解任务':'Completed continuations','分支轮换':'Branch switches','插入尝试':'Insertion attempts','末层评估':'LL evaluations',
  '状态记录':'State records','保留 DFS 栈':'Retained DFS stacks','完成枚举任务':'Completed enumeration tasks',
  '保留各分支进度':'Retaining branch progress','保留当前最佳':'Current best retained','未证明最优':'Optimum not proven',
  '步数最优已证':'HTM optimum proven','搜索范围完成':'Configured scope completed','证明深度':'Proven depth','观察朝向':'Inspection frames',
  '停止原因':'Stop reason','继续中':'In progress','有效时间':'Active time','搜索中':'Searching','搜索结束':'Search finished','已停止':'Stopped',
  '秒':'s','节点':'nodes','建表':'Table warmup','上限':'Limit','待处理':'Queued','活动':'Active','保留':'Retained',
  '末层':'LL','预解':'Pre-solve','状态':'states','转体':'Rotations','最佳':'Best','标态':'Free pair','组':'pairs','段':'stages',
  '已完成':'Completed','未完成':'Incomplete','完成':'Complete','求解出错':'Solve error','搜索出错':'Search error','检查失败':'Check failed',
  '白底':'White','黄底':'Yellow','绿底':'Green','蓝底':'Blue','红底':'Red','橙底':'Orange',
  '白':'White','黄':'Yellow','绿':'Green','蓝':'Blue','红':'Red','橙':'Orange',
  '等价执行':'Equivalent execution','可随时停止':'Can be stopped','首批候选':'Initial candidates','建立':'Creating',
  '种（同一方案）':'executions (same plan)','主手法':'Primary execution','手法':'Execution',
  '观察完成':'Inspection complete','起点':'Start','自动比较':'Automatic comparison','MCC已证':'MCC optimum proven',
  '宽层／中层':'Wide / slice','宽层搜索':'Wide-move search','面转搜索':'Face-move search','持续搜索中':'Continuous search',
  '数据加载失败':'Data loading failed','公式数据未加载':'Algorithm data unavailable','求解线程出错':'Solver worker error','搜索线程出错':'Search worker error',
  '达到节点预算':'Node budget reached','达到候选上限':'Candidate limit reached','完成设定深度':'Configured depth completed',
  '生成':'Generated','评估':'Evaluated','展开':'expansion','搜索':'search','线程':'threads','尝试至':'Attempted depth','本策略完成至':'Completed depth',
  '触及节点上限':'reached node cap','触及候选上限':'reached candidate cap','最多继续评估':'continuation evaluation limit',
  '已证明':'Proven','无解':'no solution','已搜至':'Searched depth','未证完':'unproven','正在搜索第':'Searching depth',
  '复制':'Copy','解法':'solution','排行':'ranking','无':'None',
  '已找到':'Found','条独立解法，最多显示':'distinct solutions; display limit','条；数量受约束和搜索预算影响':'results; constrained by scope and budget',
  '盲练':'Practice','遮住公式自行练习，点击步骤逐段揭晓':'Blur moves to practice; click each step to reveal',
  '观察友好度':'Inspection ease','易观察':'Easy','中等':'Medium','偏难':'Hard',
  '个预解':'roots','个候选':'candidates','个观察朝向':'inspection frames','步':'moves','条':'results','约':'~','命中':'hits','跳到第':'Jump to move',
  '（负载保护）':' (CPU protection)','（后台节能）':' (Background throttle)','禁用 ':'No ','从此步（':'Branch after ',' 后）换路线重算':' (re-solve remaining)',
};
const sources=new WeakMap(), attributes=new WeakMap();
const entries=Object.entries({...messages,...fragments}).sort((a,b)=>b[0].length-a[0].length);
const pattern=new RegExp(entries.map(([key])=>key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g');
const mapping=Object.fromEntries(entries);
export const english=text=>(messages[text]??text.replace(pattern,match=>mapping[match])).replace(/Free pair×/g,'Free pair × ');
export function sourceText(element) {
  const walk=document.createTreeWalker(element,NodeFilter.SHOW_TEXT); let text='',node;
  while((node=walk.nextNode())) {const record=sources.get(node);text+=record&&node.data===record.rendered?record.source:node.data;}
  return text;
}
export function installLanguageMenu() {
  const button=document.getElementById('languageButton'),menu=document.getElementById('languageMenu');
  let language=localStorage.getItem('cube-language')==='en'?'en':'zh';
  const translate=()=>{
    observer.disconnect();
    const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let node;
    while((node=walk.nextNode())) {
      if(node.parentElement.closest('script,style,textarea,pre code,.language-picker')) continue;
      const prior=sources.get(node),source=prior&&node.data===prior.rendered?prior.source:node.data;
      const rendered=language==='en'?english(source):source;
      if(node.data!==rendered)node.data=rendered;
      sources.set(node,{source,rendered});
    }
    for(const element of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
      if(element.closest('.language-picker')) continue;
      const prior=attributes.get(element)||{};
      for(const key of ['title','aria-label','placeholder'])if(element.hasAttribute(key)){
        const value=element.getAttribute(key),record=prior[key],source=record&&value===record.rendered?record.source:value;
        const rendered=language==='en'?english(source):source;
        if(value!==rendered)element.setAttribute(key,rendered);
        prior[key]={source,rendered};
      }
      attributes.set(element,prior);
    }
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','aria-label','placeholder']});
  };
  const observer=new MutationObserver(translate);
  const close=()=>{menu.hidden=true;button.setAttribute('aria-expanded','false');};
  const choose=next=>{
    language=next;document.documentElement.lang=language==='en'?'en':'zh-CN';
    localStorage.setItem('cube-language',language);
    if(language==='zh'){
      button.textContent='Language ▾';
      menu.setAttribute('aria-label','Language');
      const zhBtn=menu.querySelector('[data-language="zh"]'), enBtn=menu.querySelector('[data-language="en"]');
      if(zhBtn) zhBtn.textContent='CHS';
      if(enBtn) enBtn.textContent='ENG';
    } else {
      button.textContent='语言 ▾';
      menu.setAttribute('aria-label','语言');
      const zhBtn=menu.querySelector('[data-language="zh"]'), enBtn=menu.querySelector('[data-language="en"]');
      if(zhBtn) zhBtn.textContent='中';
      if(enBtn) enBtn.textContent='英';
    }
    menu.querySelectorAll('[data-language]').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.language===language)));
    translate();close();
  };
  button.onclick=()=>{menu.hidden=!menu.hidden;button.setAttribute('aria-expanded',String(!menu.hidden));if(!menu.hidden)menu.querySelector('[aria-checked="true"]').focus();};
  menu.querySelectorAll('button').forEach(b=>b.onclick=()=>{choose(b.dataset.language);button.focus();});
  menu.addEventListener('keydown',e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();const items=[...menu.querySelectorAll('button')],index=items.indexOf(document.activeElement);
    items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
  });
  document.addEventListener('click',e=>{if(!e.target.closest('.language-picker'))close();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){close();if(menu.contains(document.activeElement))button.focus();}});
  choose(language);
}
