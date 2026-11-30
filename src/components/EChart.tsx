import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

export type ChartInstance = ReturnType<typeof echarts.init>;

interface Props {
  option: object;
  height: number;
  label: string;
  onInstance?: (c: ChartInstance | null) => void;
}

export function EChart({ option, height, label, onInstance }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<ChartInstance | null>(null);
  const cb = useRef(onInstance);
  useEffect(() => {
    cb.current = onInstance;
  });

  useEffect(() => {
    const c = echarts.init(el.current!, undefined, { renderer: 'canvas' });
    chart.current = c;
    cb.current?.(c);
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
      cb.current?.(null);
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option as Record<string, unknown>, { notMerge: true });
  }, [option]);

  useEffect(() => {
    chart.current?.resize();
  }, [height]);

  return <div ref={el} className="echart" style={{ height }} role="img" aria-label={label} />;
}
