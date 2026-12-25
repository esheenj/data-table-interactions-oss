"""Real Chrome checks of synthetic table controls and downloaded CSV.

Playwright is MIT licensed and test-only. No production data or private source.
"""
import csv
import functools
import http.server
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
from playwright.sync_api import sync_playwright, expect

ROOT = Path(os.environ.get('TABLE_DEMO_ROOT') or Path(__file__).resolve().parents[1]).resolve()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class TableBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        executable = os.environ.get('BROWSER_EXECUTABLE') or next(
            (p for name in ('google-chrome', 'chromium', 'chromium-browser')
             if (p := shutil.which(name))), None)
        if not executable:
            raise RuntimeError('Chrome/Chromium is required; no skipped browser pass')
        cls.engine = sync_playwright().start()
        cls.addClassCleanup(cls.engine.stop)
        cls.browser = cls.engine.chromium.launch(executable_path=executable,
            headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
        cls.addClassCleanup(cls.browser.close)
        print('Observed Chrome version:', cls.browser.version, flush=True)
        cls.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0),
            functools.partial(QuietHandler, directory=str(ROOT)))
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.origin = f'http://127.0.0.1:{cls.server.server_port}'

    def setUp(self):
        self.context = self.browser.new_context(accept_downloads=True,
            viewport={'width': 1440, 'height': 900})
        self.addCleanup(self.context.close)
        self.external, self.errors = [], []
        def route_local(route):
            if route.request.url.startswith(self.origin + '/'):
                route.continue_()
            else:
                self.external.append(route.request.url)
                route.abort()
        self.context.route('**/*', route_local)
        self.page = self.context.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.goto(self.origin)
        expect(self.page.locator('#pager')).to_have_text('1–4 of 8')

    def tearDown(self):
        self.assertEqual(self.external, [], 'Unexpected external resource request')
        self.assertEqual(self.errors, [], 'Browser script error')

    def names(self):
        return self.page.locator('#table-body tr td:first-child').all_text_contents()

    def test_keyboard_sort_focus_and_header_semantics(self):
        self.page.keyboard.press('Tab')
        expect(self.page.locator('#query')).to_be_focused()
        for selector in ('#category', '#min-score', '#page-size', '#clear', '.scroll',
                         '[data-sort="name"]', '[data-sort="category"]',
                         '[data-sort="score"]'):
            self.page.keyboard.press('Tab')
            expect(self.page.locator(selector)).to_be_focused()
        self.page.keyboard.press('Enter')
        expect(self.page.locator('th').nth(2)).to_have_attribute('aria-sort', 'ascending')
        self.assertEqual(self.names()[0], 'Illustrative survey study')
        self.page.keyboard.press('Enter')
        expect(self.page.locator('th').nth(2)).to_have_attribute('aria-sort', 'descending')
        expect(self.page.locator('[data-sort="score"]')).to_be_focused()
        self.assertEqual(self.names()[0], 'Demo performance test')
        expect(self.page.locator('th').nth(0)).to_have_attribute('aria-sort', 'none')

    def test_combined_filters_empty_recovery_and_page_reset(self):
        self.page.locator('#next').click()
        expect(self.page.locator('#page')).to_have_text('Page 2 of 2')
        self.page.locator('#query').fill('Synthetic')
        self.page.locator('#category').select_option('research')
        expect(self.page.locator('#pager')).to_have_text('1–2 of 2')
        expect(self.page.locator('#prev')).to_be_disabled()
        self.page.locator('#category').select_option('design')
        expect(self.page.locator('#empty')).to_be_visible()
        expect(self.page.locator('#pager')).to_have_text('0 matching records')
        expect(self.page.locator('#export')).to_be_disabled()
        expect(self.page.locator('#next')).to_be_disabled()
        self.page.locator('#clear').click()
        expect(self.page.locator('#query')).to_be_focused()
        expect(self.page.locator('#pager')).to_have_text('1–4 of 8')
        self.page.locator('#next').click()
        self.page.locator('#page-size').select_option('8')
        expect(self.page.locator('#page')).to_have_text('Page 1 of 1')
        self.assertEqual(len(self.names()), 8)

    def test_actual_csv_download_contains_all_matching_rows_not_only_visible_page(self):
        self.page.locator('[data-sort="score"]').click()
        self.page.locator('[data-sort="score"]').click()
        visible = self.names()
        self.assertEqual(len(visible), 4)
        with self.page.expect_download() as pending:
            self.page.locator('#export').click()
        download = pending.value
        self.assertEqual(download.suggested_filename, 'fictional-filtered-rows.csv')
        self.assertIsNone(download.failure())
        with tempfile.TemporaryDirectory(prefix='synthetic-table-csv-') as directory:
            target = Path(directory) / 'rows.csv'
            download.save_as(target)
            rows = list(csv.reader(io.StringIO(target.read_text(encoding='utf-8-sig'))))
        self.assertEqual(rows[0], ['ID', 'Name', 'Category', 'Score'])
        self.assertEqual(len(rows[1:]), 8)
        self.assertEqual([int(r[3]) for r in rows[1:]], [98, 91, 87, 84, 76, 74, 68, 62])
        self.assertTrue(any(r[1] not in visible for r in rows[1:]))
        expect(self.page.locator('#export-status')).to_contain_text('8 fictional matching rows')
        self.page.locator('#query').fill('no-fixture-matches-this')
        expect(self.page.locator('#export')).to_be_disabled()
        expect(self.page.locator('#export-status')).to_have_text('')

    def test_narrow_layout_keeps_page_bounded_and_table_keyboard_scrollable(self):
        for width, height in ((320, 740), (375, 812), (812, 375), (1440, 900)):
            with self.subTest(width=width):
                self.page.set_viewport_size({'width': width, 'height': height})
                self.assertTrue(self.page.evaluate(
                    'document.documentElement.scrollWidth <= innerWidth'))
                expect(self.page.locator('.scroll')).to_have_attribute('role', 'region')
        self.page.set_viewport_size({'width': 320, 'height': 740})
        self.page.locator('.scroll').focus()
        self.page.keyboard.press('ArrowRight')
        self.page.wait_for_function("document.querySelector('.scroll').scrollLeft > 0")
        expect(self.page.locator('.scroll')).to_be_focused()

    def test_minimum_score_combines_filters_csv_empty_state_and_clear(self):
        self.page.locator('#next').click()
        selector=self.page.get_by_label('Minimum score', exact=True)
        selector.focus()
        self.page.keyboard.press('Home')
        self.page.keyboard.press('ArrowDown')
        expect(selector).to_have_value('70')
        expect(self.page.locator('#page')).to_have_text('Page 1 of 2')
        expect(self.page.locator('#pager')).to_have_text('1–4 of 6')
        selector.select_option('80')
        expect(self.page.locator('#pager')).to_have_text('1–4 of 4')
        self.page.locator('#query').fill('Synthetic')
        self.page.locator('#category').select_option('research')
        self.assertEqual(self.names(),['Synthetic research notes'])
        with self.page.expect_download() as pending:
            self.page.locator('#export').click()
        with tempfile.TemporaryDirectory(prefix='synthetic-score-csv-') as directory:
            target=Path(directory)/'rows.csv'
            pending.value.save_as(target)
            rows=list(csv.reader(io.StringIO(target.read_text(encoding='utf-8-sig'))))
        self.assertEqual(rows,[['ID','Name','Category','Score'],
            ['c3','Synthetic research notes','research','87']])
        selector.select_option('100')
        expect(self.page.locator('#empty')).to_be_visible()
        expect(self.page.locator('#export')).to_be_disabled()
        expect(self.page.locator('#next')).to_be_disabled()
        self.page.locator('#clear').click()
        expect(selector).to_have_value('0')
        expect(self.page.locator('#query')).to_be_focused()
        expect(self.page.locator('#pager')).to_have_text('1–4 of 8')



    def test_synthetic_experiment_worksheet_guardrail_and_invalid_input(self):
        self.page.goto(self.origin+"/experiment.html")
        expect(self.page.locator("#status")).to_contain_text("Nothing uploaded")
        expect(self.page.locator("#baseline-rate")).to_have_text("10.00%")
        expect(self.page.locator("#candidate-rate")).to_have_text("15.00%")
        expect(self.page.locator("#delta")).to_have_text("+5.00 percentage points")
        expect(self.page.locator("#decision")).to_have_text("DESCRIPTIVE UPLIFT ONLY")
        self.page.locator("#sheet").evaluate("""el=>{
          const x=JSON.parse(el.value); x.candidate.errors=17;
          x.baseline.name='<img src=x onerror=alert(1)>';
          el.value=JSON.stringify(x);
        }""")
        self.page.locator("#evaluate").click()
        expect(self.page.locator("#decision")).to_have_text("HOLD ERROR GUARDRAIL")
        self.assertEqual(self.page.locator("#result img").count(),0)
        self.page.locator("#sheet").fill('{"version":1,"baseline":{}}')
        self.page.locator("#evaluate").click()
        expect(self.page.locator("#status")).to_contain_text("Rejected:")
        expect(self.page.locator("#result")).to_be_hidden()
        self.page.locator("#reset").click()
        expect(self.page.locator("#sheet")).to_be_focused()
        self.page.set_viewport_size({"width":320,"height":700})
        self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"),320)
        self.assertIn("connect-src 'none'",self.page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute("content"))


    def test_data_quality_observatory_is_explainable_inert_and_offline(self):
        self.page.goto(self.origin+"/quality.html")
        expect(self.page.locator("#status")).to_have_text("3 fictional records reviewed · 7 findings.")
        expect(self.page.locator("#summary")).to_contain_text("0 example rows")
        self.assertEqual(self.page.locator("#rows li").count(),3)
        expect(self.page.locator("#rows li").first).to_contain_text("DUPLICATE_ID")
        expect(self.page.locator("#rows li").nth(1)).to_contain_text("DUPLICATE_ID")
        self.page.locator("#input").evaluate("""el=>{
          const rows=JSON.parse(el.value);
          rows[0].label='<img src=x onerror=alert(1)>';
          el.value=JSON.stringify(rows);
        }""")
        self.page.locator("#inspect").click()
        self.assertEqual(self.page.locator("#rows img").count(),0)
        expect(self.page.locator("#rows li").first).to_contain_text('<img src=x onerror=alert(1)>')
        self.page.locator("#input").fill('[{"id":"x","label":3}]')
        self.page.locator("#inspect").click()
        expect(self.page.locator("#status")).to_contain_text("Rejected:")
        expect(self.page.locator("#output")).to_be_hidden()
        self.page.locator("#reset").click()
        expect(self.page.locator("#input")).to_be_focused()
        self.page.set_viewport_size({"width":320,"height":720})
        self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"),320)
        self.assertIn("connect-src 'none'",self.page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute("content"))


    def test_quality_findings_filter_preserves_totals_and_complete_export(self):
        self.page.goto(self.origin+"/quality.html")
        selector=self.page.get_by_label("Show reviewed rows")
        selector.select_option("DUPLICATE_ID")
        expect(self.page.locator("#filter-status")).to_have_text("Showing 2 of 3 reviewed rows. JSON download includes all 3 reviewed rows.")
        self.assertEqual(self.page.locator("#rows li").count(),2)
        expect(self.page.locator("#rows li").first).to_contain_text("Row 1")
        expect(self.page.locator("#rows li").last).to_contain_text("Row 2")
        expect(self.page.locator("#status")).to_have_text("3 fictional records reviewed · 7 findings.")
        selector.select_option("MISSING_SCORE")
        expect(self.page.locator("#rows li")).to_contain_text("Row 2")
        with self.page.expect_download() as pending:
            self.page.locator("#download").click()
        with tempfile.TemporaryDirectory(prefix="fictional-filtered-quality-") as directory:
            target=Path(directory)/"report.json"
            pending.value.save_as(target)
            report=json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(report["inspectedRows"],3)
        self.assertEqual(report["issueCount"],7)
        self.assertEqual([row["ordinal"] for row in report["findings"]],[1,2,3])
        selector.select_option("clean")
        self.assertEqual(self.page.locator("#rows li").count(),0)
        expect(self.page.locator("#filter-empty")).to_be_visible()
        expect(self.page.locator("#filter-status")).to_contain_text("Showing 0 of 3")
        selector.focus()
        self.page.keyboard.press("Home")
        expect(selector).to_have_value("all")
        self.assertEqual(self.page.locator("#rows li").count(),3)
        self.page.locator("#input").fill('[{"id":"fresh-a","label":"<b>fictional</b>","score":42,"observedDaysAgo":0}]')
        expect(selector).to_be_disabled()
        expect(self.page.locator("#output")).to_be_hidden()
        self.page.locator("#inspect").click()
        selector.select_option("clean")
        expect(self.page.locator("#rows li")).to_contain_text("<b>fictional</b>")
        self.assertEqual(self.page.locator("#rows b").count(),0)
        selector.select_option("flagged")
        expect(self.page.locator("#filter-empty")).to_be_visible()
        self.page.locator("#input").fill("[]")
        self.page.locator("#inspect").click()
        expect(selector).to_be_disabled()
        expect(self.page.locator("#download")).to_be_disabled()
        self.page.locator("#reset").click()
        expect(selector).to_have_value("all")
        expect(selector).to_be_enabled()
        expect(self.page.locator("#input")).to_be_focused()
        self.assertEqual(self.page.locator("#rows li").count(),3)
        self.page.set_viewport_size({"width":320,"height":720})
        self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"),320)

    def test_quality_json_download_rejects_edited_or_invalid_input_and_recovers(self):
        self.page.goto(self.origin+"/quality.html")
        button=self.page.locator("#download")
        expect(button).to_be_enabled()
        with self.page.expect_download() as pending:
            button.focus()
            self.page.keyboard.press("Enter")
        download=pending.value
        self.assertEqual(download.suggested_filename,"fictional-data-quality-report.json")
        self.assertIsNone(download.failure())
        with tempfile.TemporaryDirectory(prefix="fictional-quality-json-") as directory:
            target=Path(directory)/"report.json"
            download.save_as(target)
            data=target.read_text(encoding="utf-8")
            report=json.loads(data)
        self.assertTrue(data.endswith(chr(10)))
        self.assertEqual(report["schema"],"fictional-data-quality-v1")
        self.assertEqual(report["inspectedRows"],3)
        self.assertEqual(report["issueCount"],7)
        self.assertEqual(report["cleanRows"],0)
        self.assertEqual(report["findings"][0]["issues"],["DUPLICATE_ID"])
        self.assertFalse(report["productionValidated"])
        self.assertIn("synthetic",report["disclaimer"])
        self.assertEqual(len(report["findings"]),3)
        self.assertIn("DUPLICATE_ID",report["findings"][1]["issues"])
        self.page.locator("#input").fill('[{"id":"bad","label":3}]')
        expect(button).to_be_disabled()
        expect(self.page.locator("#output")).to_be_hidden()
        self.page.locator("#inspect").click()
        expect(self.page.locator("#status")).to_contain_text("Rejected:")
        expect(button).to_be_disabled()
        # A complete valid row replaces, rather than reuses, the previous findings.
        rows=[{"id":"fresh-a","label":"<b>invented</b>","score":42,"observedDaysAgo":0}]
        self.page.locator("#input").fill(json.dumps(rows))
        self.page.locator("#inspect").click()
        expect(button).to_be_enabled()
        with self.page.expect_download() as fresh:
            button.click()
        with tempfile.TemporaryDirectory(prefix="fictional-quality-fresh-") as directory:
            target=Path(directory)/"fresh.json"
            fresh.value.save_as(target)
            report=json.loads(target.read_text(encoding="utf-8"))
        self.assertEqual(report["inspectedRows"],1)
        self.assertEqual(report["issueCount"],0)
        self.assertEqual(report["findings"],[{
            "ordinal":1,"id":"fresh-a","label":"<b>invented</b>","issues":[]}])
        self.assertEqual(self.page.locator("#rows b").count(),0)
        # Even a programmatic edit without an input event cannot export stale data.
        self.page.locator("#input").evaluate("el=>{el.value='[]';}")
        button.click()
        expect(button).to_be_disabled()
        expect(self.page.locator("#status")).to_contain_text("Input changed")
        expect(self.page.locator("#output")).to_be_hidden()
        self.page.locator("#reset").click()
        expect(self.page.locator("#input")).to_be_focused()
        expect(button).to_be_enabled()
        expect(self.page.locator("#status")).to_contain_text("3 fictional records")

if __name__ == '__main__':
    unittest.main(verbosity=2)

