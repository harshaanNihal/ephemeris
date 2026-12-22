# 06. Config

## `DEFAULT_CONFIG` (`tradingagents/default_config.py:77-206`)

An env var listed here overrides the default when set and non-empty. Its value
is coerced to the default's type; a bad boolean or number fails at startup
(`default_config.py:41-74`).

| Key | Default | Env var | Meaning |
|---|---|---|---|
| `results_dir` | `~/.tradingagents/logs` | `TRADINGAGENTS_RESULTS_DIR` | state logs, run folders, saved reports |
| `data_cache_dir` | `~/.tradingagents/cache` | `TRADINGAGENTS_CACHE_DIR` | OHLCV CSVs, SEC JSON, checkpoints |
| `memory_log_path` | `~/.tradingagents/memory/trading_memory.md` | `TRADINGAGENTS_MEMORY_LOG_PATH` | decision log |
| `memory_log_max_entries` | `None` | none | cap on resolved entries; pending never pruned |
| `llm_provider` | `"openai"` | `TRADINGAGENTS_LLM_PROVIDER` | provider for both tiers |
| `deep_think_llm` | `"gpt-6-sol"` | `TRADINGAGENTS_DEEP_THINK_LLM` | managers' model |
| `quick_think_llm` | `"gpt-6-luna"` | `TRADINGAGENTS_QUICK_THINK_LLM` | everyone else's model |
| `backend_url` | `None` | `TRADINGAGENTS_LLM_BACKEND_URL` | endpoint of `llm_provider` |
| `quick_think_provider`, `deep_think_provider` | `None` | `TRADINGAGENTS_QUICK_THINK_PROVIDER`, `..._DEEP_...` | a tier on its own provider |
| `quick_think_backend_url`, `deep_think_backend_url` | `None` | `TRADINGAGENTS_QUICK_THINK_BACKEND_URL`, `..._DEEP_...` | a tier's own endpoint |
| `google_thinking_level` | `None` | `TRADINGAGENTS_GOOGLE_THINKING_LEVEL` | Gemini thinking |
| `openai_reasoning_effort` | `None` | `TRADINGAGENTS_OPENAI_REASONING_EFFORT` | OpenAI reasoning |
| `anthropic_effort` | `None` | `TRADINGAGENTS_ANTHROPIC_EFFORT` | Claude effort |
| `temperature` | `None` | `TRADINGAGENTS_TEMPERATURE` | sent to every provider when set |
| `llm_max_retries` | `None` | `TRADINGAGENTS_LLM_MAX_RETRIES` | SDK retry budget |
| `max_tokens` | `None` | `TRADINGAGENTS_MAX_TOKENS` | output cap (`max_output_tokens` for Gemini) |
| `checkpoint_enabled` | `False` | `TRADINGAGENTS_CHECKPOINT_ENABLED` | SQLite resume per ticker |
| `output_language` | `"English"` | `TRADINGAGENTS_OUTPUT_LANGUAGE` | report language |
| `max_debate_rounds` | `1` | `TRADINGAGENTS_MAX_DEBATE_ROUNDS` | research rounds |
| `max_risk_discuss_rounds` | `1` | `TRADINGAGENTS_MAX_RISK_ROUNDS` | risk rounds |
| `max_recur_limit` | `100` | none | LangGraph `recursion_limit` |
| `max_tool_rounds` | `20` | `TRADINGAGENTS_MAX_TOOL_ROUNDS` | per-analyst tool rounds |
| `news_article_limit` | `20` | none | articles per ticker |
| `global_news_article_limit` | `10` | none | macro articles |
| `global_news_lookback_days` | `7` | none | macro window |
| `global_news_queries` | Fed, S&P 500, geopolitics, ECB/BoE/BoJ, oil | none | macro search terms |
| `data_vendors` | `core_stock_apis: yfinance`, `technical_indicators: yfinance`, `fundamental_data: sec_edgar,yfinance`, `news_data: yfinance`, `macro_data: fred`, `prediction_markets: polymarket` | none | vendor chain per category |
| `tool_vendors` | `{}` | none | per-tool override |
| `holding_period_days` | `5` | none | trading days scored after a decision |
| `benchmark_ticker` | `None` | `TRADINGAGENTS_BENCHMARK_TICKER` | overrides the suffix map |
| `benchmark_map` | `.NS → ^NSEI`, `.BO → ^BSESN`, 18 other suffixes, `"" → SPY` | none | benchmark by exchange suffix |

`set_config` merges dict-valued keys one level deep (`dataflows/config.py:23-41`).

## CLI

Flags (`cli/main.py:33-67`, `:103-120`):

| Command | Flag | Default |
|---|---|---|
| analyze (bare) | `--ticker`, `--date`, `--analysts` | asked |
| | `--save/--no-save`, `--show/--no-show`, `--html/--no-html` | asked; html yes |
| | `--checkpoint/--no-checkpoint` | `checkpoint_enabled` |
| | `--clear-checkpoints` | off |
| | `--portfolio FILE` | none |
| `backtest TICKERS` | `--start`, `--end` | required |
| | `--every N` | 7 days |
| | `--analysts`, `--asset-type`, `--portfolio`, `--run-id` | all, stock, none, new |

Interactive steps (`cli/selections.py:152-327`): 1 ticker, 2 date (default
today), 3 output language, 4 analysts, 5 research depth (1/3/5), 6 provider,
7 quick and deep models, 8 provider-specific thinking setting. A step is
skipped when its flag or env var is set. Answers are remembered in
`~/.tradingagents/cli_prefs.json`.

## Env vars outside the config

| Var | Used by |
|---|---|
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `XAI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY`, and the Qwen, GLM, MiniMax, Kimi keys | provider clients (`llm_clients/api_key_env.py`) |
| `OPENAI_COMPATIBLE_API_KEY` | generic OpenAI-compatible endpoint |
| `AWS_BEARER_TOKEN_BEDROCK`, `AWS_DEFAULT_REGION`, `AWS_PROFILE` | Bedrock |
| `OLLAMA_BASE_URL` | Ollama endpoint |
| `SEC_EDGAR_USER_AGENT` | SEC EDGAR contact |
| `FRED_API_KEY` | FRED |
| `TYPESAFE_API_KEY`, `TYPESAFE_DEFAULT_MODEL`, `TYPESAFE_BASE_URL` | Jev post screen |
| `TRADINGAGENTS_DATA_DIR` | Docker volume only |

`.env` and `.env.enterprise` are loaded at import with `find_dotenv(usecwd=True)`;
exported values win (`tradingagents/__init__.py:5-13`).

## Provider registry

Native: `openai`, `anthropic`, `google`, `azure`, `bedrock`. OpenAI-compatible
with a default base URL: `xai`, `deepseek`, `qwen`, `qwen-cn`, `glm`, `glm-cn`,
`minimax`, `minimax-cn`, `openrouter`, `mistral`, `kimi`, `groq`, `nvidia`,
`ollama`, plus `openai_compatible` with a required base URL
(`llm_clients/factory.py:7-56`, `llm_clients/openai_client.py:212-235`).

## Evidence

Inline above.

## Unknowns

- `cli_prefs.json` is read before the env overrides are applied to the
  defaults shown in prompts; the precedence between a remembered answer and an
  env var was read from `cli/run.py:59-95` but not exercised for every key.
- The model catalog (`llm_clients/model_catalog.py`) lists names such as
  `gpt-6-sol`; whether each exists at each provider today was not checked.
