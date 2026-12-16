"""Browser journeys. Default: HTTP + native ES module worker + real IndexedDB.

BROWSER_TRANSPORT=memory uses an in-memory asset loader and a real classic Worker
in a restrictive browser environment. IndexedDB/reload is skipped on opaque origins.
The transport does not replace the engine, UI, worker protocol or storage module.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import time
import unittest
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS = ROOT / 'artifacts' / 'e2e'
MEMORY = os.environ.get('BROWSER_TRANSPORT') == 'memory'
URL = os.environ.get('LAB_URL', 'http://127.0.0.1:4180')


class BrowserJourneys(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        ARTIFACTS.mkdir(parents=True, exist_ok=True)
        cls.server = None
        if MEMORY:
            subprocess.run(['node', 'scripts/test-bundle.mjs'], cwd=ROOT, check=True)
        elif not os.environ.get('LAB_URL'):
            cls.server = subprocess.Popen(['node', 'scripts/serve.mjs'], cwd=ROOT,
                                          env={**os.environ, 'PORT': '4180'}, stdout=subprocess.DEVNULL)
            for _ in range(50):
                try:
                    with urllib.request.urlopen(URL, timeout=1):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError('The static test server did not become ready.')
        cls.playwright = sync_playwright().start()
        executable = os.environ.get('CHROMIUM_PATH')
        cls.browser = cls.playwright.chromium.launch(
            executable_path=executable or None, headless=True, args=['--no-sandbox'])
        (ARTIFACTS / 'environment.json').write_text(json.dumps({
            'transport': 'in-memory assets + real classic worker' if MEMORY else 'HTTP + native module worker',
            'browser': cls.browser.version,
            'indexeddb_reload_exercised': not MEMORY,
        }, indent=2) + '\n')

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        if cls.server:
            cls.server.terminate()
            cls.server.wait(timeout=5)

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 1440, 'height': 1050}, accept_downloads=True)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.open_lab()

    def tearDown(self):
        try:
            self.assertEqual(self.errors, [], 'Unexpected browser exceptions')
            toast = self.page.locator('#toast')
            if toast.is_visible():
                self.assertNotIn('worker failed', toast.inner_text().lower())
        finally:
            self.context.close()

    def open_lab(self):
        if MEMORY:
            html = (ROOT / 'apps/web/index.html').read_text()
            html = re.sub(r'<link[^>]*>', '', html)
            html = re.sub(r'<script[^>]*>.*?</script>', '', html, flags=re.S)
            self.page.set_content(html)
            self.page.add_style_tag(content=(ROOT / 'apps/web/styles.css').read_text())
            self.page.evaluate('''code => globalThis.__KAFKA_TEST_WORKER_URL__ =
                URL.createObjectURL(new Blob([code], {type:'text/javascript'}))''',
                (ROOT / 'artifacts/browser-transport/worker.js').read_text())
            self.page.add_script_tag(content=(ROOT / 'artifacts/browser-transport/main.js').read_text())
        else:
            self.page.goto(URL)
        expect(self.page.locator('[data-broker]')).to_have_count(3)
        self.page.locator('#experience-mode').select_option('engineering')
        self.pause()

    def pause(self):
        if 'Pause' in self.page.locator('#play').inner_text():
            self.page.locator('#play').click()
        expect(self.page.locator('#play')).to_have_text('Play')

    def step(self, count=1):
        for _ in range(count):
            self.page.locator('#step').click()
        expect(self.page.locator('#play')).to_have_text('Play')

    def scenario(self, scenario):
        self.page.locator(f'[data-scenario="{scenario}"]').click()
        if self.page.locator('#dialog').is_visible():
            self.page.get_by_role('button', name='Start new run', exact=True).click()
        expect(self.page.locator(f'[data-scenario="{scenario}"]')).to_have_attribute('aria-pressed', 'true')
        self.pause()

    def slider(self, element, value):
        self.page.locator(f'#{element}').evaluate('''(node,value) => {
            node.value=String(value); node.dispatchEvent(new Event('input',{bubbles:true}));
            node.dispatchEvent(new Event('change',{bubbles:true}));
        }''', value)
        self.page.wait_for_timeout(60)

    def export_run(self):
        with self.page.expect_download() as download:
            self.page.locator('#export').click()
        path = Path(download.value.path())
        return json.loads(path.read_text())

    def test_01_boot_pause_step_and_animation(self):
        self.step(3)
        expect(self.page.locator('#metric-throughput')).to_contain_text('720')
        self.assertGreater(self.page.locator('.flow').count(), 0)
        expect(self.page.locator('#topology')).to_have_class(re.compile('paused'))
        self.page.locator('#play').click()
        expect(self.page.locator('#topology')).not_to_have_class(re.compile('paused'))
        self.page.screenshot(path=str(ARTIFACTS / 'desktop.png'), full_page=True)

    def test_02_broker_outage_minimum_isr_and_restore(self):
        self.scenario('outage')
        self.step(3)
        expect(self.page.locator('#cluster-health')).to_have_text('Degraded')
        self.page.get_by_role('button', name='Select Broker 2', exact=True).click()
        expect(self.page.locator('#selection-title')).to_contain_text('Broker 2')
        self.page.locator('#toggle-broker').click()
        self.step(3)
        expect(self.page.locator('#cluster-health')).to_have_text('Writes blocked')
        self.page.locator('#restore').click()
        self.step(14)
        expect(self.page.locator('#cluster-health')).to_have_text('Healthy')
        expect(self.page.locator('#events')).to_contain_text('caught up')

    def test_03_create_topic_producer_and_group(self):
        self.page.locator('#add-topic').click()
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#topic-select')).to_have_value('payments.events')
        expect(self.page.locator('#rate')).to_be_disabled()
        self.page.locator('#add-producer').click()
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#producer-select')).to_have_value('payment-service')
        self.page.locator('#add-group').click()
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#group-select')).to_have_value('fraud-detection')
        self.step(4)
        expect(self.page.locator('#partition-count')).to_have_text('3 partitions')
        run = self.export_run()
        self.assertIn('CreateTopic', [entry['command']['type'] for entry in run['journal']])

    def test_04_reassignment_pause_resume_and_cleanup(self):
        self.scenario('reassignment')
        self.step(2)
        expect(self.page.locator('[data-broker]')).to_have_count(4)
        self.page.get_by_role('button', name='Select Broker 4', exact=True).click()
        self.page.locator('#toggle-broker').click()
        self.step(2)
        expect(self.page.locator('#migration-status')).to_have_text('Copy paused')
        self.page.locator('#toggle-broker').click()
        self.step(24)
        expect(self.page.locator('#verify')).to_be_enabled()
        self.page.locator('#verify').click()
        expect(self.page.locator('#migration-status')).to_have_text('Verified & cleaned up')
        self.page.screenshot(path=str(ARTIFACTS / 'reassignment.png'), full_page=True)

    def test_05_cpu_recovery_preserves_workload(self):
        self.scenario('cpu')
        self.step(3)
        self.slider('skew', 0)
        self.slider('linger', 80)
        self.page.locator('#batch').select_option('65536')
        self.slider('members', 6)
        self.slider('capacity', 700)
        self.step(40)
        expect(self.page.locator('#lesson-progress')).to_have_text('Recovered and verified')
        self.assertEqual(self.page.locator('#rate').input_value(), '3000')

    def test_06_export_replay_and_branch(self):
        self.step(2)
        self.page.locator('#toggle-broker').click()
        self.step(3)
        self.page.locator('#restore').click()
        self.step(3)
        original = self.export_run()
        self.page.locator('#replay').click()
        expect(self.page.locator('#play')).to_have_text('Pause')
        self.page.locator('#speed').select_option('4')
        expect(self.page.locator('#play')).to_have_text('Play', timeout=10000)
        replayed = self.export_run()
        self.assertEqual(replayed['cursorMs'], original['cursorMs'])
        self.assertEqual(replayed['journal'], original['journal'])
        self.page.locator('#rewind').click()
        self.slider('rate', 1000)
        expect(self.page.locator('#replay-strip')).to_be_hidden()
        branch = self.export_run()
        self.assertLess(branch['cursorMs'], original['cursorMs'])
        self.assertEqual(branch['journal'][-1]['command']['changes']['rate'], 1000)

    def test_07_import_round_trip_and_version_rejection(self):
        self.step(2)
        run = self.export_run()
        run['engineVersion'] = '999.0'
        self.page.locator('#import-file').set_input_files({'name': 'bad.json', 'mimeType': 'application/json', 'buffer': json.dumps(run).encode()})
        expect(self.page.locator('#toast')).to_contain_text('different engine/profile')
        run['engineVersion'] = '0.2.0'
        self.page.locator('#import-file').set_input_files({'name': 'valid.json', 'mimeType': 'application/json', 'buffer': json.dumps(run).encode()})
        self.page.get_by_role('button', name='Apply change').click()
        restored = self.export_run()
        self.assertEqual(restored, run)
        self.page.locator('#play').click()
        expect(self.page.locator('#play')).to_have_text('Pause')

    def test_08_offsets_are_separate(self):
        self.page.locator('#auto-commit').uncheck()
        self.step(3)
        self.page.locator('#restart-group').click()
        self.step(4)
        expect(self.page.locator('#events')).to_contain_text('restarting from committed offsets')
        text = self.page.locator('#metric-lag-foot').inner_text()
        self.assertNotIn('| 0 reprocessed', text)
        for label in ['Fetched', 'Processed', 'Committed']:
            expect(self.page.locator('#offsets')).to_contain_text(label)

    def test_09_keyboard_and_reduced_motion(self):
        header = self.page.get_by_role('button', name='Select Broker 2', exact=True)
        header.focus()
        self.page.keyboard.press('Enter')
        expect(self.page.locator('#selection-title')).to_contain_text('Broker 2')
        self.page.get_by_role('button', name='Select Broker 2', exact=True).focus()
        self.page.keyboard.press('Alt+ArrowRight')
        run = self.export_run()
        self.assertIn('broker:b2', run['layout'])
        self.page.emulate_media(reduced_motion='reduce')
        self.assertEqual(self.page.locator('.flow').first.evaluate('n=>getComputedStyle(n).animationName'), 'none')
        self.page.locator('h1').click()
        self.page.keyboard.press('Space')
        expect(self.page.locator('#play')).to_have_text('Pause')
        self.page.locator('#about').click()
        expect(self.page.locator('#dialog')).to_be_visible()
        self.page.keyboard.press('Escape')
        expect(self.page.locator('#dialog')).to_be_hidden()

    def test_10_mobile_layout_has_no_document_overflow(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.step(2)
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        expect(self.page.locator('#play')).to_be_visible()
        self.page.screenshot(path=str(ARTIFACTS / 'mobile.png'), full_page=True)

    def test_11_invalid_topic_does_not_mutate_cluster(self):
        self.page.locator('#add-topic').click()
        self.page.locator('input[name="name"]').fill('orders.events')
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('.form-error')).to_contain_text('already exists')
        self.page.keyboard.press('Escape')
        self.assertEqual(self.page.locator('#topic-select option').count(), 1)

    def test_12_no_external_application_requests(self):
        external = []
        self.page.on('request', lambda r: external.append(r.url) if r.url.startswith(('http://', 'https://')) and not r.url.startswith(URL) else None)
        self.step(4)
        self.page.locator('#about').click()
        self.page.keyboard.press('Escape')
        self.assertEqual(external, [])

    @unittest.skipIf(MEMORY, 'Opaque in-memory origin: real IndexedDB/reload must run through HTTP in CI.')
    def test_13_save_reload_and_continue(self):
        self.step(4)
        self.page.locator('#save').click()
        expect(self.page.locator('#toast')).to_contain_text('Checkpoint saved')
        self.page.reload()
        expect(self.page.locator('[data-broker]')).to_have_count(3)
        self.page.locator('#load').click()
        self.page.locator('#load-manual').click()
        expect(self.page.locator('#clock')).to_contain_text('00:04')
        self.step(1)
        expect(self.page.locator('#clock')).to_contain_text('00:05')

    def test_14_expand_existing_topic_preview_discovery_and_offsets(self):
        self.step(2)
        self.page.locator('#add-broker').click()
        self.page.locator('#offset-reset').select_option('earliest')
        self.page.locator('#increase-partitions').click()
        self.page.locator('#new-partition-total').fill('10')
        expect(self.page.locator('#partition-preview tbody tr')).to_have_count(4)
        expect(self.page.locator('#partition-preview')).to_contain_text('B4')
        expect(self.page.locator('#partition-cli')).to_contain_text('--partitions 10')
        self.page.screenshot(path=str(ARTIFACTS / 'partition-expansion-dialog.png'), full_page=True)
        self.page.locator('#expansion-confirm').check()
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#partition-count')).to_have_text('10 partitions')
        expect(self.page.locator('#play')).to_have_text('Play')
        expect(self.page.locator('#assignment-note')).to_contain_text('discovery pending')
        self.step(3)
        expect(self.page.locator('#assignment-note')).to_contain_text('10 partitions')
        expect(self.page.locator('#events')).to_contain_text('Existing progress is retained')
        self.page.locator('[data-partition="orders.events:6"]').first.click()
        expect(self.page.locator('#partition-title')).to_contain_text('P6')
        run = self.export_run()
        self.assertIn({'type': 'IncreasePartitions', 'topicId': 'orders.events', 'totalCount': 10}, [e['command'] for e in run['journal']])
        self.page.screenshot(path=str(ARTIFACTS / 'expanded-cluster.png'), full_page=True)

    def test_15_expansion_rejects_shrinking_and_requires_acknowledgement(self):
        self.page.locator('#increase-partitions').click()
        self.page.locator('#new-partition-total').fill('6')
        expect(self.page.locator('#partition-preview')).to_contain_text('greater than 6')
        expect(self.page.get_by_role('button', name='Apply change')).to_be_disabled()
        self.page.locator('#new-partition-total').fill('8')
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#dialog')).to_be_visible()
        expect(self.page.locator('#partition-count')).to_have_text('6 partitions')
        self.page.locator('#expansion-confirm').check()
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#partition-count')).to_have_text('8 partitions')

    def test_16_progressive_hints_and_one_step_assistance(self):
        self.scenario('cpu')
        self.page.locator('#hint').click()
        expect(self.page.locator('#hint-copy')).to_contain_text('Inspect')
        expect(self.page.locator('#apply-hint')).to_be_hidden()
        self.page.locator('#hint').click()
        expect(self.page.locator('#hint-copy')).to_contain_text('cannot split')
        self.page.locator('#hint').click()
        expect(self.page.locator('#hint-copy')).to_contain_text('Set Extra traffic share to P0 to 0%')
        self.page.screenshot(path=str(ARTIFACTS / 'progressive-hints.png'), full_page=True)
        self.page.locator('#apply-hint').click()
        expect(self.page.locator('#skew')).to_have_value('0')
        expect(self.page.locator('#hint-copy')).to_contain_text('Allow batches to form')
        expect(self.page.locator('#assistance-status')).to_contain_text('ASSISTED RUN')
        self.page.locator('#locate-hint').click()
        expect(self.page.locator('#linger')).to_be_focused()
        self.assertTrue(self.export_run()['assisted'])

    def start_solver(self):
        self.page.locator('#auto-solve').click()
        self.page.get_by_role('button', name='Start walkthrough', exact=True).click()
        expect(self.page.locator('#assistance-status')).to_contain_text('ASSISTED RUN')
        self.pause()

    def test_17_autosolve_each_stock_exercise_uses_normal_recovery(self):
        for scenario in ['outage', 'cpu', 'reassignment', 'lag']:
            with self.subTest(scenario=scenario):
                self.scenario(scenario)
                self.step(4)
                self.start_solver()
                for _ in range(80):
                    self.step()
                    if self.page.locator('#lesson-progress').inner_text() == 'Recovered and verified':
                        break
                expect(self.page.locator('#lesson-progress')).to_have_text('Recovered and verified')
                expect(self.page.locator('#lesson-eyebrow')).to_contain_text('ASSISTED')
                expect(self.page.locator('#assistance-status')).to_contain_text('full verification window')
                self.assertGreaterEqual(int(self.page.locator('#rate').input_value()), 3000 if scenario == 'cpu' else 720)
                run = self.export_run()
                self.assertTrue(run['assisted'])
                self.assertGreater(len(run['journal']), 0)
                if scenario == 'cpu':
                    self.page.screenshot(path=str(ARTIFACTS / 'cpu-assisted-recovery.png'), full_page=True)
                if scenario == 'reassignment':
                    expect(self.page.locator('#migration-status')).to_have_text('Verified & cleaned up')

    def test_18_autosolve_stop_and_manual_override(self):
        self.scenario('cpu')
        self.start_solver()
        self.page.locator('#auto-solve').click()
        expect(self.page.locator('#assistance-status')).to_contain_text('Stopped')
        run = self.export_run()
        self.step(3)
        self.assertEqual(self.export_run()['journal'], run['journal'])
        self.start_solver()
        self.slider('linger', 40)
        expect(self.page.locator('#assistance-status')).to_contain_text('Manual edit')
        expect(self.page.locator('#auto-solve')).to_have_text('Autosolve')

    def test_19_expansion_dialog_mobile_keyboard_and_limits(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.page.locator('#increase-partitions').click()
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        self.page.locator('#new-partition-total').fill('12')
        self.page.locator('#expansion-confirm').focus()
        self.page.keyboard.press('Space')
        self.page.get_by_role('button', name='Apply change').click()
        expect(self.page.locator('#increase-partitions')).to_be_disabled()
        self.step(2)
        expect(self.page.locator('#partition-count')).to_have_text('12 partitions')
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        self.page.screenshot(path=str(ARTIFACTS / 'mobile-expanded.png'), full_page=True)

    def test_20_expansion_export_import_replay(self):
        self.step(2)
        self.page.locator('#increase-partitions').click()
        self.page.locator('#new-partition-total').fill('9')
        self.page.locator('#expansion-confirm').check()
        self.page.get_by_role('button', name='Apply change').click()
        self.step(2)
        run = self.export_run()
        self.page.locator('#import-file').set_input_files({'name': 'expansion.json', 'mimeType': 'application/json', 'buffer': json.dumps(run).encode()})
        self.page.get_by_role('button', name='Apply change').click()
        self.assertEqual(self.export_run(), run)
        expect(self.page.locator('#partition-count')).to_have_text('9 partitions')
        self.page.locator('#replay').click()
        # Wait for the worker to acknowledge starting replay before checking its end.
        expect(self.page.locator('#play')).to_have_text('Pause')
        self.page.locator('#speed').select_option('4')
        expect(self.page.locator('#play')).to_have_text('Play', timeout=10000)
        self.assertEqual(self.export_run(), run)

    def test_21_learning_help_explains_defaults_and_keeps_run_unchanged(self):
        self.step(2)
        before = self.export_run()
        self.page.locator('#experience-mode').select_option('beginner')
        expect(self.page.locator('#understand-panel')).to_be_visible()
        expect(self.page.locator('#context-setup')).to_contain_text('18 current replica placements')
        self.page.locator('[data-help="linger"]').click()
        expect(self.page.locator('#help-dialog')).to_be_visible()
        expect(self.page.locator('#help-body')).to_contain_text('5 ms (Kafka 4.1 Java producer)')
        expect(self.page.locator('#help-body')).to_contain_text('20 ms (starter workload)')
        expect(self.page.locator('#play')).to_have_text('Play')
        self.page.keyboard.press('Escape')
        expect(self.page.locator('[data-help="linger"]')).to_be_focused()
        self.assertEqual(self.export_run(), before)
        self.page.screenshot(path=str(ARTIFACTS / 'learning-overview.png'), full_page=True)

    def test_22_searchable_reference_navigation_preserves_experiment(self):
        self.step(3)
        before = self.export_run()
        self.page.locator('#nav-knowledge').click()
        expect(self.page.locator('#knowledge-page')).to_be_visible()
        expect(self.page.locator('#simulator-page')).to_be_hidden()
        self.page.locator('#knowledge-search').fill('linger.ms')
        expect(self.page.locator('#knowledge-count')).to_have_text('1 guide')
        expect(self.page.locator('#knowledge-article h2')).to_contain_text('linger.ms')
        self.page.screenshot(path=str(ARTIFACTS / 'knowledge-centre.png'), full_page=True)
        self.page.locator('#knowledge-article').focus()
        self.page.keyboard.press('Space')
        expect(self.page.locator('#play')).to_have_text('Play')
        self.page.locator('#knowledge-category').select_option('Consumer')
        expect(self.page.locator('#knowledge-count')).to_have_text('0 guides')
        expect(self.page.locator('#knowledge-article')).to_contain_text('No matching guide')
        self.page.locator('#nav-simulator').click()
        self.assertEqual(self.export_run(), before)

    def test_23_interactive_legend_is_keyboard_operable_and_does_not_change_engine(self):
        before = self.export_run()
        self.page.locator('#legend-replica').focus()
        self.page.keyboard.press('Enter')
        expect(self.page.locator('#topology')).to_have_attribute('data-focus', 'replica')
        expect(self.page.locator('#legend-replica')).to_have_attribute('aria-pressed', 'true')
        expect(self.page.locator('#legend-explanation')).to_contain_text('SELECTED partition')
        self.assertLess(float(self.page.locator('.flow.produce').first.evaluate('n=>getComputedStyle(n).opacity')), .1)
        self.assertEqual(float(self.page.locator('.flow.replica').first.evaluate('n=>getComputedStyle(n).opacity')), 1)
        self.page.locator('#legend-all').click()
        self.assertEqual(self.export_run(), before)

    def test_24_added_broker_has_context_and_an_action_explanation(self):
        self.page.locator('#experience-mode').select_option('beginner')
        self.page.locator('#add-broker').click()
        expect(self.page.locator('#effect-title')).to_contain_text('New capacity, not new placement')
        expect(self.page.locator('#effect-unchanged')).to_contain_text('stayed')
        expect(self.page.locator('#context-attention-title')).to_contain_text('B4 has no assigned replicas')
        self.page.locator('#context-details').click()
        expect(self.page.locator('#help-body')).to_contain_text('Checked across all topics')
        self.page.locator('#help-body [data-locate="move"]').click()
        expect(self.page.locator('#help-dialog')).to_be_hidden()
        expect(self.page.locator('#move')).to_be_focused()
        self.page.screenshot(path=str(ARTIFACTS / 'broker-explained.png'), full_page=True)

    def test_25_metric_explanation_distinguishes_processing_from_commits(self):
        self.page.locator('#auto-commit').uncheck()
        self.step(4)
        self.page.locator('[data-help="lag"]').click()
        expect(self.page.locator('#help-body')).to_contain_text('committed lag /')
        expect(self.page.locator('#help-body')).to_contain_text('does not prove slow processing')
        self.page.keyboard.press('Escape')
        self.page.locator('#understand-toggle').click()
        self.page.locator('#context-details').click()
        expect(self.page.locator('#help-body')).to_contain_text('Processed work is not yet committed')

    def test_26_interactive_examples_are_isolated_from_the_running_experiment(self):
        before = self.export_run()
        self.page.locator('[data-help="linger"]').click()
        demo = self.page.locator('#help-body [data-demo="batch"]')
        initial = demo.locator('[data-demo-result]').inner_text()
        demo.locator('[data-demo-input="linger"]').evaluate("n=>{n.value='80';n.dispatchEvent(new Event('input',{bubbles:true}))}")
        self.assertNotEqual(demo.locator('[data-demo-result]').inner_text(), initial)
        expect(demo.locator('[data-demo-output]')).to_have_text('80 ms')
        self.page.screenshot(path=str(ARTIFACTS / 'configuration-help.png'), full_page=True)
        self.page.keyboard.press('Escape')
        self.page.locator('[data-help="min-isr"]').click()
        expect(self.page.locator('#help-body [data-demo-result]')).to_contain_text('All 3 current ISR replicas')
        self.page.locator('#help-body [data-demo-input="isr"]').evaluate("n=>{n.value='1';n.dispatchEvent(new Event('input',{bubbles:true}))}")
        expect(self.page.locator('#help-body [data-demo-result]')).to_contain_text('Write blocked')
        self.page.keyboard.press('Escape')
        self.assertEqual(self.export_run(), before)

    def test_27_eight_step_tour_requires_predictions_and_observed_actions(self):
        self.page.locator('#tour-open').click()
        expect(self.page.locator('#tour-next')).to_be_disabled()
        self.page.locator('[data-answer="1"]').click()
        expect(self.page.locator('#tour-next')).to_be_disabled()
        self.page.get_by_role('button', name='Select Broker 2', exact=True).click()
        expect(self.page.locator('#tour-next')).to_be_enabled()
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="0"]').click()
        self.page.locator('[data-partition="orders.events:1"]').first.click()
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="1"]').click()
        self.slider('rate', 800)
        self.step(1)
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="0"]').click()
        self.page.locator('#legend-replica').click()
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="1"]').click()
        self.slider('members', 3)
        self.step(1)
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="0"]').click()
        self.page.locator('#auto-commit').uncheck()
        self.step(2)
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="1"]').click()
        self.slider('linger', 40)
        self.page.locator('#batch').select_option('65536')
        self.page.locator('#tour-next').click()
        self.page.locator('[data-answer="0"]').click()
        self.page.locator('#toggle-broker').click()
        self.step(2)
        self.page.locator('#restore').click()
        self.step(3)
        self.page.screenshot(path=str(ARTIFACTS / 'guided-introduction.png'), full_page=True)
        self.page.locator('#tour-next').click()
        expect(self.page.locator('#tour-title')).to_contain_text('core learning loop')
        expect(self.page.locator('#tour-panel')).to_contain_text('changes remain')

    def test_28_beginner_mode_reveals_hidden_controls_when_help_locates_them(self):
        self.page.locator('#experience-mode').select_option('beginner')
        expect(self.page.locator('#auto-commit')).to_be_hidden()
        self.page.locator('#nav-knowledge').click()
        self.page.locator('#knowledge-search').fill('auto.offset.reset')
        self.page.locator('#knowledge-article [data-locate="offset-reset"]').click()
        expect(self.page.locator('#simulator-page')).to_be_visible()
        expect(self.page.locator('#offset-reset')).to_be_visible()
        expect(self.page.locator('#offset-reset')).to_be_focused()
        expect(self.page.locator('#advanced-toggle')).to_have_attribute('aria-expanded', 'true')

    def test_29_search_handles_markup_and_empty_results_as_text(self):
        self.page.locator('#nav-knowledge').click()
        self.page.locator('#knowledge-search').fill('<img src=x onerror=alert(1)>')
        expect(self.page.locator('#knowledge-count')).to_have_text('0 guides')
        expect(self.page.locator('#knowledge-page img')).to_have_count(0)
        self.page.locator('#knowledge-search').fill('CPU')
        expect(self.page.locator('#knowledge-count')).not_to_have_text('0 guides')

    def test_30_learning_views_fit_mobile_and_reduced_motion(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.page.locator('#experience-mode').select_option('beginner')
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        self.page.screenshot(path=str(ARTIFACTS / 'mobile-learning.png'), full_page=True)
        self.page.locator('#nav-knowledge').click()
        self.page.locator('#knowledge-search').fill('linger.ms')
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        self.page.screenshot(path=str(ARTIFACTS / 'mobile-knowledge.png'), full_page=True)
        self.page.locator('#nav-simulator').click()
        self.page.locator('[data-help="batch"]').click()
        self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 391)
        self.page.emulate_media(reduced_motion='reduce')
        self.assertEqual(self.page.locator('.flow').first.evaluate('n=>getComputedStyle(n).animationName'), 'none')

    def test_31_autosolve_actions_are_explained_without_silent_recovery(self):
        self.scenario('cpu')
        self.start_solver()
        self.step(5)
        self.page.locator('#effect-history').click()
        expect(self.page.locator('#help-body')).to_contain_text('Producer input changed')
        expect(self.page.locator('#help-body')).to_contain_text('Expected effects are not claims')
        expect(self.page.locator('#help-body')).to_contain_text('hotKeyPercent=0')

    @unittest.skipIf(MEMORY, 'Learning preference persistence and browser history need a real HTTP origin.')
    def test_32_learning_preferences_reload_and_reference_deep_link(self):
        self.page.locator('#experience-mode').select_option('beginner')
        self.page.locator('#welcome-dismiss').click()
        self.page.reload()
        expect(self.page.locator('#experience-mode')).to_have_value('beginner')
        expect(self.page.locator('#welcome-strip')).to_be_hidden()
        self.page.goto(URL + '/#knowledge/linger')
        expect(self.page.locator('#knowledge-article h2')).to_contain_text('linger.ms')
        expect(self.page.locator('#simulator-page')).to_be_hidden()

    def test_33_learning_dialog_is_keyboard_dismissible_without_toggling_play(self):
        self.page.locator('[data-help="cpu"]').focus()
        self.page.keyboard.press('Enter')
        expect(self.page.locator('#help-dialog')).to_be_visible()
        self.page.locator('#help-body').click()
        self.page.keyboard.press('Space')
        expect(self.page.locator('#play')).to_have_text('Play')
        self.page.keyboard.press('Escape')
        expect(self.page.locator('[data-help="cpu"]')).to_be_focused()


if __name__ == '__main__':
    unittest.main(verbosity=2)
