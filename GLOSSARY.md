# Ephemeris

A desk of AI analysts that studies one Indian stock at a time and ends with a rating, for analysis and paper trading only.

## Language

**Run**:
One analysis of one stock as of one date.
_Avoid_: Job, analysis

**Daily run**:
One pass over the watchlist as of today, made of the runs that are due.
_Avoid_: Batch, cron job

### How a run ends

**Finished**:
The run reached a rating and is saved.
_Avoid_: Done, completed, succeeded

**Stopped**:
The run ended part way, after it began asking models, and can be continued from where it left off.
_Avoid_: Failed, crashed, errored

**Refused**:
The run never started because its stock cannot be tested, such as one with too little price history. Trying again soon would not help.
_Avoid_: Failed, skipped, rejected

**Blocked**:
The run never started because something it needs was unavailable, such as the price source or the plan's usage. Trying again later may work.
_Avoid_: Failed, skipped, unreachable
