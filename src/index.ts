import { World } from './ecs/World';
import { AgentFactory } from './agents/AgentFactory';
import { LLMClient } from './llm/LLMClient';
import { JsonStore } from './persistence/JsonStore';

// Global Systems
import { AgentManagerSystem } from './systems/global/AgentManagerSystem';
import { EventBusSystem } from './systems/global/EventBusSystem';
import { CommunicationSystem } from './systems/global/CommunicationSystem';
import { TaskDistributionSystem } from './systems/global/TaskDistributionSystem';

// Local Systems
import { DecisionSystem } from './systems/local/DecisionSystem';

// Server
import { createServer } from './server/server';

async function main() {
  console.log(`
  ╔═══════════════════════════════════════╗
  ║         ⚔️  STEELCLAW  ⚔️              ║
  ║     Persistent Agentic Workforce      ║
  ╚═══════════════════════════════════════╝
  `);

  // Initialize core services
  const store = new JsonStore();
  const llm = new LLMClient(
    process.env.LLM_BASE_URL || 'http://localhost:1234/v1',
    process.env.LLM_API_KEY || 'lm-studio',
    process.env.LLM_MODEL || 'openai/gpt-oss-20b'
  );

  // Create the ECS world
  const world = new World();

  // Initialize global systems
  const commSystem = new CommunicationSystem();
  const taskSystem = new TaskDistributionSystem();
  const agentManagerSystem = new AgentManagerSystem();
  const eventBusSystem = new EventBusSystem();

  // Initialize local systems
  const decisionSystem = new DecisionSystem(llm, commSystem);

  // Register systems
  world.addGlobalSystem(eventBusSystem);
  world.addGlobalSystem(commSystem);
  world.addGlobalSystem(taskSystem);
  world.addGlobalSystem(agentManagerSystem);
  world.addLocalSystem(decisionSystem);

  // Create starter agents
  const agents = AgentFactory.createStarterAgents();
  for (const agent of agents) {
    world.addEntity(agent);
    const identity = agent.getComponent<import('./components/Identity').Identity>('identity');
    console.log(`  [+] Agent spawned: ${identity?.name} — ${identity?.title}`);
  }

  // Save initial state
  saveWorldState(world, store);

  // Start the web server
  const port = parseInt(process.env.PORT || '3000', 10);
  createServer(world, commSystem, taskSystem, port);

  // Start the world tick loop (every 8 seconds for MVP to avoid spamming LLM)
  const tickRate = parseInt(process.env.TICK_RATE || '2000', 10);
  world.start(tickRate);

  console.log(`  [*] Tick rate: ${tickRate}ms`);
  console.log(`  [*] LLM: ${process.env.LLM_BASE_URL || 'http://localhost:1234/v1'}`);
  console.log(`  [*] Agents: ${agents.length}`);
  console.log('');

  // Periodic state save (every 60 seconds)
  setInterval(() => {
    saveWorldState(world, store);
  }, 60000);

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n  [!] Shutting down STEELCLAW...');
    world.stop();
    saveWorldState(world, store);
    process.exit(0);
  });
}

function saveWorldState(world: World, store: JsonStore): void {
  try {
    store.save('world_state', world.serialize());
  } catch (err) {
    console.error('[Persistence] Failed to save world state:', err);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
