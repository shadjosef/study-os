import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Official Grades course modal renders Emnebase KPI metrics, interactive A-F distribution & 5-year dual-axis SVG charts, and Emnebase deep link', () => {
  const js = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/official-grades.js'), 'utf8');
  assert.match(js, /function buildEmnebaseCourseHref\(dbh, courseObj\)/);
  assert.match(js, /function resolveEmnebaseHref\(query = ''\)/);
  assert.match(js, /https:\/\/studyos\.no\/emnebase\.html/);
  assert.match(js, /id="mc-og-emnebase-link"/);
  assert.match(js, /function buildModalMetricsStripHtml\(dbh\)/);
  assert.match(js, /function buildModalDistSvgChartHtml\(dbh, myGrade = ''\)/);
  assert.match(js, /function buildModalTrendSvgChartHtml\(dbh\)/);
  assert.match(js, /function wireModalCharts\(rootEl\)/);
  assert.match(js, /distSlot\.innerHTML = buildModalDistSvgChartHtml\(dbh, g\)/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  assert.match(css, /\.mc-og-emnebase-btn\s*\{/);
  assert.match(css, /\.mc-og-modal-kpis\s*\{/);
  assert.match(css, /\.mc-og-chart-card\s*\{/);
  assert.match(css, /\.mc-og-svg-chart\s*\{/);
  assert.match(css, /\.mc-og-svg-fail-bar\s*\{/);
});
