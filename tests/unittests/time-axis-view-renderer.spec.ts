/* eslint-disable @typescript-eslint/no-floating-promises */
import { expect } from 'chai';
import { describe, it } from 'node:test';

import { TextWidthCache } from '../../src/model/text-width-cache';
import { TimeAxisViewRendererOptions } from '../../src/renderers/itime-axis-view-renderer';
import { TimeAxisViewRenderer, TimeAxisViewRendererData } from '../../src/renderers/time-axis-view-renderer';

interface MeasureContext {
	measureText(text: string): Pick<TextMetrics, 'width' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'>;
	save(): void;
	restore(): void;
	textBaseline: CanvasTextBaseline;
	font: string;
}

interface FakeTarget {
	useMediaCoordinateSpace(cb: (scope: { context: unknown; mediaSize: { height: number } }) => unknown): unknown;
	useBitmapCoordinateSpace(cb: (scope: { context: unknown; bitmapSize: { height: number }; horizontalPixelRatio: number; verticalPixelRatio: number }) => unknown): unknown;
}

function fakeMeasureCtx(): MeasureContext {
	return {
		measureText: (text: string) => ({
			width: text.length * 10,
			actualBoundingBoxAscent: 0,
			actualBoundingBoxDescent: 0,
		}),
		save: () => {},
		restore: () => {},
		textBaseline: 'alphabetic' as CanvasTextBaseline,
		font: '',
	};
}

interface Recorded {
	boxAnchorY?: number;
	tickTop?: number;
	tickBottom?: number;
	textTranslateY?: number;
	mirrorTranslateY?: number;
	mirrorScaleY?: number;
}

function fakeTarget(bitmapHeight: number, recorded: Recorded): FakeTarget {
	const bitmapCtx = {
		fillStyle: '',
		beginPath: () => {},
		translate: (x: number, y: number) => {
			recorded.mirrorTranslateY = y;
		},
		scale: (x: number, y: number) => {
			recorded.mirrorScaleY = y;
		},
		moveTo: (x: number, y: number) => {
			recorded.boxAnchorY = y;
		},
		lineTo: () => {},
		arcTo: () => {},
		fill: () => {},
		fillRect: (x: number, y: number, w: number, h: number) => {
			recorded.tickTop = y;
			recorded.tickBottom = y + h;
		},
	};
	const textCtx = {
		...fakeMeasureCtx(),
		textAlign: 'left' as CanvasTextAlign,
		fillStyle: '',
		translate: (x: number, y: number) => {
			recorded.textTranslateY = y;
		},
		fillText: () => {},
	};
	return {
		useMediaCoordinateSpace: (cb: (scope: { context: unknown; mediaSize: { height: number } }) => unknown) =>
			cb({ context: textCtx, mediaSize: { height: bitmapHeight } }),
		useBitmapCoordinateSpace: (cb: (scope: { context: unknown; bitmapSize: { height: number }; horizontalPixelRatio: number; verticalPixelRatio: number }) => unknown) =>
			cb({ context: bitmapCtx, bitmapSize: { height: bitmapHeight }, horizontalPixelRatio: 1, verticalPixelRatio: 1 }),
	};
}

function rendererOptions(position: 'top' | 'bottom'): TimeAxisViewRendererOptions {
	return {
		borderSize: 1,
		baselineOffset: 0,
		paddingTop: 3,
		paddingBottom: 11,
		paddingHorizontal: 9,
		tickLength: 5,
		fontSize: 12,
		font: '12px sans-serif',
		widthCache: new TextWidthCache(),
		labelBottomOffset: 4,
		position,
	};
}

function rendererData(): TimeAxisViewRendererData {
	return {
		visible: true,
		background: '#000',
		color: '#fff',
		text: 'label',
		width: 200,
		coordinate: 100,
		tickVisible: true,
	};
}

// maps a coordinate recorded in the label box's own space to the y it lands on
// once the renderer's optional mirror transform (translate down, scale y by -1)
// has been applied
function onScreenY(recorded: Recorded, y: number): number {
	if (recorded.mirrorScaleY === -1) {
		return (recorded.mirrorTranslateY ?? 0) - y;
	}

	return y;
}

describe('TimeAxisViewRenderer position mirroring', () => {
	// labelHeight = ceil(border 1 + tick 5 + paddingTop 3 + font 12 + paddingBottom 11) = 32, widget height 40
	it('bottom: box anchored to widget top, text below border+tick+paddingTop', () => {
		const recorded: Recorded = {};
		const target = fakeTarget(40, recorded);
		const renderer = new TimeAxisViewRenderer();
		renderer.setData(rendererData());
		renderer.draw(target as never, rendererOptions('bottom'));

		// yText = 0 + border 1 + tick 5 + paddingTop 3 + fontSize/2 6 = 15
		expect(recorded.textTranslateY).to.be.equal(15);
		// tick from 0 to 5
		expect(recorded.tickTop).to.be.equal(0);
		expect(recorded.tickBottom).to.be.equal(5);
		// box path starts at the widget's top edge
		expect(recorded.boxAnchorY).to.be.equal(0);
		// nothing is mirrored for the default bottom position
		expect(recorded.mirrorScaleY).to.be.equal(undefined);
	});

	it('top: box anchored to widget bottom, text below paddingBottom from the free edge', () => {
		const recorded: Recorded = {};
		const target = fakeTarget(40, recorded);
		const renderer = new TimeAxisViewRenderer();
		renderer.setData(rendererData());
		renderer.draw(target as never, rendererOptions('top'));

		// yBox = 40 - 32 = 8; yText = 8 + paddingBottom 11 + fontSize/2 6 = 25
		expect(recorded.textTranslateY).to.be.equal(25);
		// the box is drawn once in its own space and mirrored onto the bottom edge
		expect(recorded.mirrorTranslateY).to.be.equal(40);
		expect(recorded.mirrorScaleY).to.be.equal(-1);
		expect(onScreenY(recorded, recorded.boxAnchorY as number)).to.be.equal(40);
		// tick mirrored to the attachment (bottom) edge: from 40 - 5 = 35 to 40
		expect(onScreenY(recorded, recorded.tickBottom as number)).to.be.equal(35);
		expect(onScreenY(recorded, recorded.tickTop as number)).to.be.equal(40);
	});
});
