// The demo's guide to running the real app. Only the demo page shows it, and
// every command and claim here follows README.md.

const REPO = "https://github.com/harshaanNihal/ephemeris";
const TERMS = "https://code.claude.com/docs/en/legal-and-compliance";

const Commands = ({ lines }) => <pre><code>{lines.join("\n")}</code></pre>;

export function RunLocally() {
  return (
    <article className="panel guide">
      <header className="panel-head"><h2>Run it yourself</h2></header>
      <p>This page is a demo. Every company, price, rating and score here is invented, including how the named models did. It cannot run an analysis. The real Ephemeris runs on your own computer and studies real NSE and BSE stocks.</p>

      <h3>What you need</h3>
      <ul>
        <li>Git, and Node.js 22.12 or later.</li>
        <li>One of two ways to reach a model. Either an API key from one provider, such as OpenRouter, Anthropic, OpenAI or Google. Or a Claude subscription, with Claude Code installed and signed in.</li>
      </ul>

      <h3>1. Get the code</h3>
      <Commands lines={[`git clone ${REPO}`, "cd ephemeris", "npm install", "cp .env.example .env"]} />

      <h3>2. Choose the model provider</h3>
      <p>With an API key, open <code>.env</code> and fill in your key. OpenRouter is the default, so <code>OPENROUTER_API_KEY</code> is enough. For another provider, also set its name. For example:</p>
      <Commands lines={["EPHEMERIS_LLM_PROVIDER=anthropic", "ANTHROPIC_API_KEY=your-key"]} />
      <p>With a Claude subscription, run <code>claude</code> once and type <code>/login</code>. Then:</p>
      <Commands lines={["echo EPHEMERIS_LLM_PROVIDER=claude-code >> .env"]} />
      <p>This route runs your own Claude Code on your own machine and is meant for personal use, so read <a href={TERMS} target="_blank" rel="noopener noreferrer">Anthropic's terms for Claude Code</a>.</p>

      <h3>3. Start the app</h3>
      <Commands lines={["npm run up"]} />
      <p>Then open <code>http://127.0.0.1:4900</code> in your browser. The app answers only on your computer. Press Ctrl-C in the terminal to stop it.</p>

      <h3>4. Make your first run</h3>
      <p>On the page, type a ticker such as <code>RELIANCE.NS</code> under New run and press Start run. Or use a second terminal in the same folder:</p>
      <Commands lines={["npm start -- --ticker RELIANCE.NS"]} />
      <p>A run takes roughly 12 to 18 minutes, depending on the provider and its models (measured in November 2026). It costs something each time. A subscription counts it against your plan's usage limits. An API key spends credits.</p>

      <h3>What stays on your computer</h3>
      <ul>
        <li>Reports, ratings, the memory of past calls, the paper book and your watchlist, in the <code>.ephemeris</code> folder in your home directory.</li>
        <li>Your keys, in <code>.env</code>. The page in your browser never receives them.</li>
      </ul>

      <h3>What leaves your computer</h3>
      <ul>
        <li>The model provider receives each prompt. It holds the stock's prices, news, figures and social posts, the agents' reports and lessons from past calls. If you record a paper order, it also holds your paper cash and positions.</li>
        <li>Data sources receive the symbol or company name you ask about. They include Yahoo Finance, Google News, Reddit and StockTwits. FRED and the NSE website are used only if you turn them on.</li>
        <li>Your browser loads its font from Google Fonts.</li>
      </ul>

      <h3>What it does not do</h3>
      <p>Ephemeris places no real orders. It does analysis and paper trading only, and nothing it says is investment advice.</p>
      <p>Showing its ratings to other people needs SEBI Research Analyst registration.</p>
      <p>The <a href={`${REPO}#readme`} target="_blank" rel="noopener noreferrer">README</a> covers the rest.</p>
    </article>
  );
}
