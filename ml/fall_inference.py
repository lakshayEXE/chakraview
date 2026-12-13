import numpy as np
import pandas as pd
from collections import deque
import time
HZ=50
WINDOW=150
HOP=25
CHANNELS=['ax', 'ay', 'az', 'gx', 'gy', 'gz']

import numpy as np

STATS = ['mean','std','min','max','range','rms','p10','p90','rate_mean','rate_max','peak_position']

def names(mode='6axis'):
    if mode not in ('accel','6axis'):
        raise ValueError('Invalid mode')
    out = []
    for prefix in (['a','g'] if mode=='6axis' else ['a']):
        out += [f'{prefix}_{s}' for s in STATS]
        for i in range(3):
            out += [f'{prefix}_part{i+1}_{s}' for s in ['mean','std','min','max']]
    return out

def extract(window, mode='6axis'):
    x = np.asarray(window, dtype=float)
    if x.shape != (WINDOW,6) or not np.isfinite(x).all():
        raise ValueError('Expected 150 x 6 finite synchronized readings')
    names(mode)
    a = np.linalg.norm(x[:,:3], axis=1)
    g = np.linalg.norm(x[:,3:], axis=1)
    out = []
    for m in ([a,g] if mode=='6axis' else [a]):
        rate = np.abs(np.diff(m))*HZ
        out.extend([m.mean(),m.std(),m.min(),m.max(),np.ptp(m),
                    np.sqrt(np.mean(m*m)),np.quantile(m,.1),np.quantile(m,.9),
                    rate.mean(),rate.max(),np.argmax(m)/(WINDOW-1)])
        for part in np.array_split(m,3):
            out.extend([part.mean(),part.std(),part.min(),part.max()])
    return np.asarray(out)

def predict_window(bundle,window):
    f=extract(window,bundle['mode'])
    frame=pd.DataFrame([f],columns=bundle['features'])
    score=float(bundle['model'].predict_proba(frame)[0,1])
    return {'fall_detected':score>=bundle['threshold'],'fall_score':score}


class Detector:
    def __init__(self,bundle):
        self.bundle=bundle; self.bands={}
    def ingest(self,msg):
        band=str(msg['band_id']); seq=int(msg['sequence_id']); ts=int(msg['timestamp_ms'])
        vals=np.array([msg[c] for c in CHANNELS],dtype=float)
        if not np.isfinite(vals).all():
            self.bands.pop(band,None)
            return dict(band_id=band,status='INVALID_SENSOR_DATA')
        s=self.bands.setdefault(band,dict(buffer=deque(maxlen=WINDOW),count=0,last=None,received=time.monotonic()))
        last=s['last']; fault=False
        if last is not None:
            if seq==last[0] and ts==last[1]: return None # duplicate
            if seq!=last[0]+1 or not 15<=ts-last[1]<=25:
                s['buffer'].clear(); s['count']=0; fault=True
        s['last']=(seq,ts); s['received']=time.monotonic(); s['buffer'].append(vals); s['count']+=1
        if fault: return dict(band_id=band,status='DATA_GAP_RESET',timestamp_ms=ts)
        if len(s['buffer'])<WINDOW or (s['count']-WINDOW)%HOP: return None
        f=extract(np.array(s['buffer']),self.bundle['mode'])
        score=float(self.bundle['model'].predict_proba(pd.DataFrame([f],columns=self.bundle['features']))[0,1])
        return dict(band_id=band,timestamp_ms=ts,status='POTENTIAL_FALL' if score>=self.bundle['threshold'] else 'NO_FALL_DETECTED',fall_detected=score>=self.bundle['threshold'],fall_score=score)
    def offline_bands(self,timeout_s=2):
        now=time.monotonic()
        return [band for band,s in self.bands.items() if now-s['received']>timeout_s]

