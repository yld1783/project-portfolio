-- MySQL 8.4 / SQLite. All queries are read-only.
SELECT source, COUNT(*) AS requests FROM events GROUP BY source;

SELECT project, COUNT(*) AS requests, SUM(tin) AS input_tokens,
       SUM(tout) AS output_tokens, COUNT(latency) AS timed_requests
FROM events
WHERE source = 'azure'
GROUP BY project
ORDER BY requests DESC;

-- Prices are hypothetical USD per million tokens.
SELECT project, ROUND(SUM(3*tin + 12*tout) / 1000000.0, 4) AS estimated_usd,
       ROUND(AVG(3*tin + 12*tout) / 1000.0, 4) AS estimated_usd_per_thousand
FROM events WHERE source = 'azure'
GROUP BY project;

-- Each event must match exactly one effective price row.
SELECT COUNT(*) AS priced, SUM(
  (e.tin-COALESCE(e.cached,0))*r.uncached + COALESCE(e.cached,0)*r.hit + e.tout*r.output
) AS micro_usd
FROM events e JOIN rates r ON r.plan='standard'
 AND r.since = (SELECT MAX(v.since) FROM rates v
                 WHERE v.plan=r.plan AND v.since<=SUBSTR(e.ts,1,10))
WHERE e.source='azure';
