const disciplines = window.DISCIPLINES;
const edges = window.EDGES;
const roadmap = window.ROADMAP;

const graph = document.getElementById('graph');
const details = document.getElementById('details');
const roadmapEl = document.getElementById('roadmap');

function layoutNodes(list) {
  const platform = { id: 'platform', name: 'AI Engineering Platform', x: 50, y: 50 };
  const radius = 38;
  const cx = 50, cy = 50;
  const nodes = [platform];
  list.forEach((d, i) => {
    const angle = (i / list.length) * Math.PI * 2 - Math.PI / 2;
    nodes.push({ ...d, x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  });
  return nodes;
}

let currentFilter = 'all';
let currentSearch = '';

function visibleDisciplines() {
  return disciplines.filter(d => {
    if (currentFilter !== 'all' && String(d.phase) !== currentFilter) return false;
    if (currentSearch && !d.name.toLowerCase().includes(currentSearch)) return false;
    return true;
  });
}

function renderGraph() {
  graph.innerHTML = '';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'line';
  graph.appendChild(svg);
  const nodes = layoutNodes(visibleDisciplines());
  const pos = {};
  nodes.forEach(n => { pos[n.id] = n; });

  edges.forEach(([a, b]) => {
    if (!pos[a] || !pos[b]) return;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', pos[a].x + '%');
    line.setAttribute('y1', pos[a].y + '%');
    line.setAttribute('x2', pos[b].x + '%');
    line.setAttribute('y2', pos[b].y + '%');
    line.setAttribute('stroke', '#475569');
    line.setAttribute('stroke-width', '1.5');
    svg.appendChild(line);
  });

  nodes.forEach(n => {
    const el = document.createElement('div');
    el.className = 'node' + (n.id === 'platform' ? ' platform' : '');
    el.style.left = n.x + '%';
    el.style.top = n.y + '%';
    el.style.transform = 'translate(-50%, -50%)';
    el.textContent = n.name;
    el.addEventListener('click', () => showDetails(n));
    graph.appendChild(el);
  });
}

function showDetails(n) {
  if (n.id === 'platform') {
    details.innerHTML = '<h2>AI Engineering Platform</h2><p>Orchestrator ties all 16 disciplines together (see src/orchestrator/platform.ts).</p>';
    return;
  }
  const d = disciplines.find(x => x.id === n.id);
  const phaseInfo = roadmap.find(p => p.phase === d.phase);
  details.innerHTML = `
    <h2>${d.name}</h2>
    <p><strong>Core unit:</strong> ${d.core}</p>
    <p><strong>Question:</strong> ${d.question}</p>
    <p><strong>Roadmap phase:</strong> Phase ${d.phase} — ${phaseInfo ? phaseInfo.title : ''}</p>
    <p><strong>Why it matters:</strong> This discipline owns the decision “${d.question}” — get it wrong and downstream disciplines inherit the error. Its architecture below shows the components that make that decision reliably.</p>
    <p><strong>Architecture:</strong></p>
    ${d.components.map(c => `<span class="comp">${c}</span>`).join('')}
    <p><strong>Inputs:</strong> ${d.inputs.join(', ')}</p>
    <p><strong>Outputs:</strong> ${d.outputs.join(', ')}</p>
    <p><strong>Links:</strong></p>
    ${d.links.map(l => `<a class="link" href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join('')}
  `;
}

function renderRoadmap() {
  roadmapEl.innerHTML = '<h2>Roadmap</h2>';
  roadmap.forEach(p => {
    const div = document.createElement('div');
    div.className = 'phase';
    div.innerHTML = `<h3>Phase ${p.phase}: ${p.title}</h3><ul>${p.milestones.map(m => `<li>${m}</li>`).join('')}</ul>`;
    roadmapEl.appendChild(div);
  });
}

document.getElementById('search').addEventListener('input', e => {
  currentSearch = e.target.value.toLowerCase();
  renderGraph();
});
document.getElementById('phaseFilter').addEventListener('change', e => {
  currentFilter = e.target.value;
  renderGraph();
});

renderGraph();
renderRoadmap();
showDetails({ id: 'platform' });
