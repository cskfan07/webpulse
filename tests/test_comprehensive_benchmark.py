import copy
import json
from pathlib import Path
import tempfile
import unittest

from benchmark_suite_report import HTTP_MODES, validate, summarize, compare, forecasts, render
from comprehensive_benchmark import load_case


def report():
    runs=[]
    for mode in HTTP_MODES:
        tasks=[dict(at=at,kind='search' if i%2==0 else 'media',index=i//2,ok=(mode=='predictive' or i!=0),durationMs=i+1) for i,at in enumerate(range(3,27,5))]
        runs.append(dict(mode=mode,repeat=1,scenario='stable',durationSeconds=35,warmup=dict(catalogItems=4,referenceHash='test'),tasks=tasks,proxy=dict(payloadBytes=200 if mode=='predictive' else 100,requests=5),forecastEvaluation=[dict(horizonSeconds=5,counts=dict(truePositive=1,trueNegative=2,falsePositive=1,falseNegative=0,pending=2,unobserved=1))] if mode=='predictive' else None))
    return dict(schema=2,scenario='stable',repeats=1,runs=runs)


class SuiteTests(unittest.TestCase):
    def test_complete_case(self):
        self.assertEqual(validate(report(),'original','stable',1),'test')

    def test_duplicate_or_missing(self):
        r=report();r['runs'][-1]=r['runs'][0]
        with self.assertRaises(ValueError):validate(r,'original','stable',1)

    def test_wrong_catalog_or_schedule(self):
        r=report()
        with self.assertRaises(ValueError):validate(r,'expanded','stable',1)
        r['runs'][0]['tasks'][0]['at']=2
        with self.assertRaises(ValueError):validate(r,'original','stable',1)

    def test_reference_mismatch(self):
        r=report();r['runs'][-1]['warmup']['referenceHash']='changed'
        with self.assertRaises(ValueError):validate(r,'original','stable',1)

    def test_negative_savings_and_weighted_completion(self):
        r=report();rows=summarize(r['runs'],'original');c=compare(rows,'original')[0]
        self.assertEqual(c['bodyReductionPct'],-100);self.assertAlmostEqual(c['completionPoints'],20)
        self.assertEqual(rows[3]['completed'],5)
        self.assertEqual(rows[3]['byKind']['media']['completed'],2)

    def test_forecast_denominators(self):
        row=forecasts(report()['runs'],'original')[0]
        self.assertEqual(row['scored'],4);self.assertEqual(row['accuracy'],75);self.assertEqual(row['precision'],50);self.assertEqual(row['recall'],100)

    def test_report_and_checkpoint_validation(self):
        r=report()
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'case.json';p.write_text(json.dumps(r));p.with_suffix('.partial.json').write_text(json.dumps(r));p.with_suffix('.html').write_text('test')
            self.assertEqual(load_case(Path(d))[0],r)
            changed=copy.deepcopy(r);changed['runs'].pop();p.with_suffix('.partial.json').write_text(json.dumps(changed))
            with self.assertRaises(RuntimeError):load_case(Path(d))
        rows=summarize(r['runs'],'original')
        html=render(dict(status='incomplete',expectedCases=2,repeats=1,pooled={},cases=[dict(workload='original',scenario='stable',rawHtml='a.html',rawJson='a.json',summary=rows,comparisons=compare(rows,'original'))]))
        self.assertIn('incomplete',html);self.assertIn('-100.00',html);self.assertIn('a.json',html)


if __name__=='__main__':unittest.main()
