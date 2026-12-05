import unittest
from video_benchmark_metrics import aggregate, summarize_run, render_report


def fixture(position=3, ended=False, startup=100):
    return {'mode':'predictive','product':'laptop','position':position,'ended':ended,'mediaError':None,'startedAt':1000,'endedAt':5000 if ended else None,
            'openStallMs':100,'frames':72,'droppedFrames':2,
            'metrics':{'duration':4,'startupMs':startup,'stalls':1,'stallMs':500,'bytes':400,'switches':1,'predictiveFragments':1,'failedDownloads':1},
            'fragments':[{'index':0,'quality':'high','startSeconds':0,'endSeconds':2,'mediaBytes':200,'initBytes':10,'predictive':False},
                         {'index':1,'quality':'low','startSeconds':2,'endSeconds':4,'mediaBytes':100,'initBytes':10,'predictive':True}], 'probes':[], 'events':[]}


class MetricsTests(unittest.TestCase):
    def test_quality_duration_and_open_stall(self):
        r=summarize_run(fixture())
        self.assertEqual((r['highPlayedSeconds'],r['lowPlayedSeconds'],r['stallMs']),(2,1,600))
        self.assertEqual(r['receivedNotAttributedToAppendBytes'],80)
        self.assertEqual(r['unplayedAppendedMediaBytes'],0)
        self.assertFalse(r['completed'])

    def test_wholly_unplayed_only(self):
        self.assertEqual(summarize_run(fixture(2))['unplayedAppendedMediaBytes'],100)
        self.assertEqual(summarize_run(fixture(0))['unplayedAppendedMediaBytes'],300)

    def test_completion_requires_end_event(self):
        self.assertFalse(summarize_run(fixture(4))['completed'])
        self.assertEqual(summarize_run(fixture(4,True))['completionMs'],4000)

    def test_null_startup_and_noncompletion_preserved(self):
        r=summarize_run(fixture(0,startup=None))
        s=aggregate([{'mode':'standard','result':r}])[0]
        self.assertIsNone(s['medianStartupMs']);self.assertIsNone(s['medianCompletionMs']);self.assertEqual(s['completionPct'],0)

    def test_transfer_accounting_and_missing_legacy_fields(self):
        f=fixture();self.assertIsNone(summarize_run(f)['cancelledBytes'])
        f['metrics'].update(cancelledDownloads=1,cancelledBytes=30,failedBytes=20,peakBufferSeconds=4.5,peakWarningBufferSeconds=3.5,forecastQualityFragments=2)
        r=summarize_run(f)
        self.assertEqual(r['receivedNotAttributedToAppendBytes'],80)
        self.assertEqual(r['otherUnattributedBytes'],30)
        self.assertEqual(r['forecastQualityFragments'],2)
        s=aggregate([{'mode':'predictive','result':r}])[0]
        self.assertEqual(s['meanCancelledBytes'],30)
        self.assertEqual(s['meanPeakWarningBufferSeconds'],3.5)

    def test_report_escapes_scope_and_zero_baseline(self):
        f=fixture(4,True);r=summarize_run(f); b={**r,'receivedBytes':0}
        runs=[{'mode':'predictive','repeat':1,'result':r,'evidence':f},{'mode':'standard','repeat':1,'result':b,'evidence':f}]
        html=render_report({'scenario':'<script>','product':'laptop','repeats':1,'scope':'<unsafe>','summary':aggregate(runs),'runs':runs})
        self.assertNotIn('<script>',html);self.assertIn('&lt;unsafe&gt;',html);self.assertIn('Mean video body B',html)

if __name__=='__main__': unittest.main()
