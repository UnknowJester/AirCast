import {timing} from '../electron/profiles.mjs'
export type AirPlayVideoTarget = {
  width: number;
  height: number;
  maxFPS: number;

  displayUUID?: string;
  hdr?: string;
  receiverName?: string;
  receiverModel?: string;
};
function makeEven(value: number) {
  return Math.max(
    2,
    Math.floor(value / 2) * 2,
  );
}


function fitVideoSize(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number,
  maxHeight: number,
) {
  const scale =
    Math.min(
      1,
      maxWidth / sourceWidth,
      maxHeight / sourceHeight,
    );

  return {
    width:
      makeEven(
        sourceWidth * scale,
      ),

    height:
      makeEven(
        sourceHeight * scale,
      ),
  };
}


function getAvcCodec(
  width: number,
  height: number,
  fps: number,
) {
  const pixels =
    width * height;

  // 4K60
  if (
    width >= 3840 &&
    height >= 2160 &&
    fps > 30
  ) {
    // High Profile, Level 5.2
    return "avc1.640034";
  }

  // 4K30 / 1440p class
  if (
    pixels >
    1920 * 1080
  ) {
    // High Profile, Level 5.1
    return "avc1.640033";
  }

  // 1080p60
  if (fps > 30) {
    // High Profile, Level 4.2
    return "avc1.64002A";
  }

  // 1080p30 and below
  // High Profile, Level 4.1
  return "avc1.640029";
}


function getVideoBitrate(
  width: number,
  height: number,
  fps: number,
) {
  const calculated =
    Math.round(
      width *
      height *
      fps *
      0.07,
    );

  return Math.max(
    4_000_000,
    Math.min(
      calculated,
      35_000_000,
    ),
  );
}


export async function chooseAirPlayH264Config(
  receiver:
    AirPlayVideoTarget,

  captureWidth: number,
  captureHeight: number,
  captureFPS: number,
) {
  const receiverFPS =
    Math.max(
      1,
      Math.min(
        60,
        receiver.maxFPS || 30,
      ),
    );

  const sourceFPS =
    Math.max(
      1,
      Math.min(
        receiverFPS,
        captureFPS || receiverFPS,
      ),
    );

  const candidates: Array<{
    width: number;
    height: number;
    framerate: number;
  }> = [];

  const seen =
    new Set<string>();

  function addCandidate(
    maxWidth: number,
    maxHeight: number,
    fps: number,
  ) {
    const availableWidth =
      Math.min(
        receiver.width,
        maxWidth,
      );

    const availableHeight =
      Math.min(
        receiver.height,
        maxHeight,
      );

    const fitted =
      fitVideoSize(
        captureWidth,
        captureHeight,
        availableWidth,
        availableHeight,
      );

    const framerate =
      Math.max(
        1,
        Math.min(
          fps,
          sourceFPS,
          receiverFPS,
        ),
      );

    const key =
      `${fitted.width}x${fitted.height}@${framerate}`;

    if (seen.has(key)) {
      return;
    }

    seen.add(key);

    candidates.push({
      ...fitted,
      framerate,
    });
  }

  // First try the highest resolution
  // both the source and receiver can use.
  addCandidate(
    receiver.width,
    receiver.height,
    sourceFPS,
  );

  addCandidate(
    receiver.width,
    receiver.height,
    30,
  );

  // Then safe fallbacks.
  addCandidate(
    1920,
    1080,
    60,
  );

  addCandidate(
    1920,
    1080,
    30,
  );

  addCandidate(
    1280,
    720,
    60,
  );

  addCandidate(
    1280,
    720,
    30,
  );

  for (
    const candidate
    of candidates
  ) {
    const codec =
      getAvcCodec(
        candidate.width,
        candidate.height,
        candidate.framerate,
      );

    const bitrate =
      getVideoBitrate(
        candidate.width,
        candidate.height,
        candidate.framerate,
      );

    const accelerationModes = [
      "prefer-hardware",
      "prefer-software",
    ] as const;

    for (
      const hardwareAcceleration
      of accelerationModes
    ) {
      const config = {
        codec,

        width:
          candidate.width,

        height:
          candidate.height,

        bitrate,

        framerate:
          candidate.framerate,

        hardwareAcceleration,

        latencyMode:
          "realtime" as const,

        avc: {
          format:
            "avc" as const,
        },
      };

      try {
        const support =
          await VideoEncoder
            .isConfigSupported(
              config,
            );

        console.log(
          "[AirSpan] H.264 candidate:",
          {
            supported:
              support.supported,

            codec,

            width:
              candidate.width,

            height:
              candidate.height,

            framerate:
              candidate.framerate,

            bitrate,

            hardwareAcceleration,
          },
        );

        if (support.supported) {
          return config;
        }
      } catch (error) {
        console.warn(
          "[AirSpan] H.264 candidate failed:",
          {
            codec,
            width:
              candidate.width,
            height:
              candidate.height,
            framerate:
              candidate.framerate,
            error,
          },
        );
      }
    }
  }

  return null;
}
function copyCodecDescription(
  value: any,
) {
  if (!value) {
    return null;
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(
      value,
    ).slice();
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ).slice();
  }

  return null;
}


export async function startH264EncoderProbe(
  stream: MediaStream,
  config: any,
  lowLatency: boolean,
  onFailure: () => void,
  report:(rate:number,drops:number)=>void,
  pressure:()=>boolean,
) {
  const {queueLimit}=timing(lowLatency)
  const track =
    stream.getVideoTracks()[0];

  if (!track) {
    throw new Error(
      "No video track is available for H.264 encoding.",
    );
  }
  const desktopBridge =
  (
    window as any
  ).airspanDesktop as {
    sendAirPlayVideoCodec?: (
  payload: {
    data: Uint8Array;
    width: number;
    height: number;
    timestamp: number;
  },
) => void;

    sendAirPlayVideoFrame?: (
      payload: {
        data: Uint8Array;
        keyFrame: boolean;
        timestamp: number;
      },
    ) => void;
  };

  const targetWidth =
    Number(config.width);

  const targetHeight =
    Number(config.height);

  const targetFPS =
    Math.max(
      1,
      Number(config.framerate) || 30,
    );

  type TrackProcessorLike = {
    readable: ReadableStream<VideoFrame>;
  };

  type TrackProcessorConstructor =
    new (options: {
      track: MediaStreamTrack;
      maxBufferSize?: number;
    }) => TrackProcessorLike;

  const TrackProcessor =
    (
      window as typeof window & {
        MediaStreamTrackProcessor?:
          TrackProcessorConstructor;
      }
    ).MediaStreamTrackProcessor;

  let trackReader:
    ReadableStreamDefaultReader<VideoFrame> |
    null = null;

  if (TrackProcessor) {
    try {
      const processor =
        new TrackProcessor({
          track,
          ...(lowLatency ? {maxBufferSize:1} : {}),
        });

      trackReader =
        processor.readable.getReader();
    } catch (error) {
      console.warn(
        "[AirSpan] MediaStreamTrackProcessor setup failed; using video fallback:",
        error,
      );
    }
  }

  let sourceVideo:
    HTMLVideoElement | null = null;

  if (!trackReader) {
    sourceVideo =
      document.createElement(
        "video",
      );

    sourceVideo.muted = true;
    sourceVideo.playsInline = true;
    sourceVideo.srcObject = stream;

    // Keep the fallback element connected and renderable. Chromium can
    // stop advancing a detached MediaStream video after its first frame.
    Object.assign(
      sourceVideo.style,
      {
        position: "fixed",
        width: "1px",
        height: "1px",
        left: "0",
        top: "0",
        opacity: "0.001",
        pointerEvents: "none",
      },
    );

    sourceVideo.setAttribute(
      "aria-hidden",
      "true",
    );

    document.body.appendChild(
      sourceVideo,
    );

    if (
      sourceVideo.readyState <
      HTMLMediaElement.HAVE_METADATA
    ) {
      await new Promise<void>(
        (resolve) => {
          sourceVideo?.addEventListener(
            "loadedmetadata",
            () => resolve(),
            {
              once: true,
            },
          );
        },
      );
    }

    await sourceVideo.play();
  }

  const canvas =
    document.createElement(
      "canvas",
    );

  canvas.width =
    targetWidth;

  canvas.height =
    targetHeight;

  const context =
    canvas.getContext(
      "2d",
      {
        alpha: false,
      },
    );

  if (!context) {
    throw new Error(
      "Could not create the H.264 scaling canvas.",
    );
  }

  let stopped = false;

  let frameTimerID = 0;

  let framePumpPromise:
    Promise<void> | null = null;

  let inputCount = 0;
  let outputCount = 0;
  let sourceFrameCount = 0;
  let queueSkipCount = 0;
  let encodeErrorCount = 0;
  let ipcFrameCount = 0;
  let lastInputTimestamp = 0;
  let lastOutputTimestamp = 0;
  let statsTimerID = 0;

  let decoderConfigLogged =
    false;

  const encoder =
    new VideoEncoder({
      output(
        chunk,
        metadata,
      ) {
        outputCount += 1;
        lastOutputTimestamp =
          Number(chunk.timestamp) || 0;

        if (
          !decoderConfigLogged &&
          metadata?.decoderConfig
            ?.description
        ) {
          const description =
            copyCodecDescription(
              metadata
                .decoderConfig
                .description,
            );

          if (description) {
            decoderConfigLogged =
              true;
desktopBridge
  ?.sendAirPlayVideoCodec?.({
    data:
      description,

    width:
      targetWidth,

    height:
      targetHeight,

    timestamp:
      chunk.timestamp,
  });
            console.log(
              "[AirSpan] H.264 codec data:",
              {
                bytes:
                  description
                    .byteLength,

                firstByte:
                  description[0],

                codec:
                  metadata
                    .decoderConfig
                    .codec,

                codedWidth:
                  metadata
                    .decoderConfig
                    .codedWidth,

                codedHeight:
                  metadata
                    .decoderConfig
                    .codedHeight,
              },
            );
          }
        }
const encodedData =
  new Uint8Array(
    chunk.byteLength,
  );

chunk.copyTo(
  encodedData,
);

desktopBridge
  ?.sendAirPlayVideoFrame?.({
    data:
      encodedData,

    keyFrame:
      chunk.type === "key",

    timestamp:
      chunk.timestamp,
  });
        ipcFrameCount += 1;
        if (outputCount <= 5) {
          console.log(
            "[AirSpan] H.264 encoded frame:",
            {
              number:
                outputCount,

              type:
                chunk.type,

              bytes:
                chunk.byteLength,

              timestamp:
                chunk.timestamp,
            },
          );
        }
      },

      error(error) {
        encodeErrorCount += 1;
        if(!stopped)onFailure();
        console.error(
          "[AirSpan] H.264 encoder error:",
          error,
        );
      },
    });

  encoder.configure(
    config,
  );
  let blocked=false, forceKey=false, lastDrop=0, lastFrames=0, smooth=0, bad=0
  let bitrate=config.bitrate
  let lastAdjust=performance.now()
  report(bitrate,0)
  const adaptation=window.setInterval(()=>{
    if(stopped||encoder.state!=='configured')return
    const skip=queueSkipCount-lastDrop,frames=inputCount-lastFrames
    lastDrop=queueSkipCount;lastFrames=inputCount
    const overloaded=blocked||pressure()||skip>Math.max(3,(skip+frames)*.08)
    if(overloaded){bad++;smooth=0}else{bad=0;if(frames>5)smooth++}
    const now=performance.now()
    const lower=Math.min(config.bitrate,Math.max(2200000,Math.round(config.bitrate*.52)))
    const next=bad>=2?Math.max(lower,Math.floor(bitrate*.8)):smooth>=12?Math.min(config.bitrate,Math.ceil(bitrate*1.1)):bitrate
    if(!lowLatency && now-lastAdjust>4000 && next!==bitrate && !encoder.encodeQueueSize){
      try{
        encoder.configure({...config,bitrate:next})
        bitrate=next;forceKey=true;lastAdjust=now;smooth=0;bad=0
      }catch{lastAdjust=now}
    }
    report(bitrate,queueSkipCount)
  },1000)
  const offFlow=(window as any).airspanDesktop.onVideoFlow((value:boolean)=>{blocked=value});

  console.log(
    "[AirSpan] H.264 encoder configured:",
    {
      codec:
        config.codec,

      width:
        targetWidth,

      height:
        targetHeight,

      framerate:
        targetFPS,

      bitrate:
        config.bitrate,

      hardwareAcceleration:
        config.hardwareAcceleration,
    },
  );

  const frameIntervalMs =
    1000 / targetFPS;

  const frameIntervalUs =
    frameIntervalMs * 1000;

  const encodeSource = (
    source: CanvasImageSource,
    ageMs=0,
  ) => {
    if (stopped || encoder.state !== "configured") {
      return false;
    }

    if (blocked || encoder.encodeQueueSize >= queueLimit) {
      queueSkipCount += 1;
      return false;
    }

    let frame:
      VideoFrame | null = null;

    try {
      const timestamp =
        Math.round(
          (
            performance.timeOrigin +
            performance.now()-ageMs
          ) * 1000,
        );

      // Reuse captured frames directly when no scaling is required.
      if (source instanceof VideoFrame && source.displayWidth === targetWidth &&
          source.displayHeight === targetHeight && source.visibleRect?.width === targetWidth &&
          source.visibleRect?.height === targetHeight) {
        frame = new VideoFrame(source,{timestamp});
      } else {
        context.drawImage(source,0,0,targetWidth,targetHeight);
        frame = new VideoFrame(canvas,{timestamp});
      }
      // Keyframe immediately, then
      // approximately every two seconds.
      const keyFrame =
        forceKey || inputCount === 0 ||
        inputCount %
          Math.max(
            1,
            Math.round(
              targetFPS * 2,
            ),
          ) ===
            0;

      encoder.encode(
        frame,
        {
          keyFrame,
        },
      );

      forceKey=false;
      inputCount += 1;
      lastInputTimestamp = timestamp;
      return true;
    } catch (error) {
      encodeErrorCount += 1;
      console.error(
        "[AirSpan] Could not encode H.264 frame:",
        error,
      );

      return false;
    } finally {
      frame?.close();
    }
  };

  if (trackReader) {
    const reader = trackReader;

    framePumpPromise =
      (async () => {
        let sourceOrigin=Infinity;
        let nextFrameAt =
          Number.NEGATIVE_INFINITY;

        while (!stopped) {
          let result:
            ReadableStreamReadResult<VideoFrame>;

          try {
            result =
              await reader.read();
          } catch (error) {
            if (!stopped) {
              onFailure();
              console.error(
                "[AirSpan] Could not read captured video frame:",
                error,
              );
            }

            break;
          }

          if (result.done) {
            if(!stopped)onFailure();
            break;
          }

          const sourceFrame =
            result.value;

          sourceFrameCount += 1;

          try {
            const sourceTimestamp =
              Number(
                sourceFrame.timestamp,
              );

            // Capture is capped at the negotiated rate. Keep a phase-aligned
            // deadline so small timestamp variations don't discard alternate frames.
            if (sourceTimestamp < nextFrameAt - frameIntervalUs * 0.45) continue;
            const delta=performance.now()-sourceTimestamp/1000
            if (Number.isFinite(delta)) sourceOrigin=Math.min(sourceOrigin,delta)
            const age=Number.isFinite(delta)?Math.min(120,Math.max(0,delta-sourceOrigin)):0
            if (encodeSource(sourceFrame,age) && Number.isFinite(sourceTimestamp)) {
              nextFrameAt = Math.max(nextFrameAt, sourceTimestamp - frameIntervalUs * 0.45) + frameIntervalUs;
            }
          } finally {
            sourceFrame.close();
          }
        }
      })();

    console.log(
      "[AirSpan] H.264 track-driven frame pump started.",
    );
  } else if (sourceVideo) {
    const pumpFallbackFrame = () => {
      if (stopped) {
        return;
      }

      frameTimerID =
        window.setTimeout(
          pumpFallbackFrame,
          frameIntervalMs,
        );

      encodeSource(
        sourceVideo,
      );
    };

    pumpFallbackFrame();

    console.log(
      "[AirSpan] H.264 video-element fallback frame pump started.",
    );
  }

  statsTimerID =
    window.setInterval(
      () => {
        console.log(
          "[AirSpan][renderer-video-stats] " +
            JSON.stringify({
              sourceFrameCount,
              inputCount,
              outputCount,
              ipcFrameCount,
              queueSkipCount,
              encodeErrorCount,
              encoderState:
                encoder.state,
              encodeQueueSize:
                encoder.encodeQueueSize,
              lastInputTimestamp,
              lastOutputTimestamp,
              trackReadyState:
                track.readyState,
              trackMuted:
                track.muted,
              trackEnabled:
                track.enabled,
              sourceReadyState:
                sourceVideo?.readyState ?? null,
              sourceCurrentTime:
                sourceVideo?.currentTime ?? null,
              sourcePaused:
                sourceVideo?.paused ?? null,
              sourceEnded:
                sourceVideo?.ended ?? null,
              documentVisibility:
                document.visibilityState,
            }),
        );
      },
      10000,
    );

  return () => {
    if (stopped) {
      return;
    }

    stopped = true;
    offFlow();
    clearInterval(adaptation);

    try {
      if (frameTimerID) {
        window.clearTimeout(
          frameTimerID,
        );
      }

      if (statsTimerID) {
        window.clearInterval(
          statsTimerID,
        );
      }
    } catch {
      // Ignore callback cleanup errors.
    }

    try {
      void trackReader
        ?.cancel()
        .catch(() => {
          // The reader may already be closed by the ended track.
        });
    } catch {
      // Ignore reader cleanup errors.
    }

    void framePumpPromise
      ?.catch(() => {
        // Individual reader failures are logged by the frame pump.
      });

    if (sourceVideo) {
      sourceVideo.pause();
      sourceVideo.srcObject = null;
      sourceVideo.remove();
    }

    try {
      if (
        encoder.state !==
        "closed"
      ) {
        encoder.close();
      }
    } catch {
      // Ignore shutdown errors.
    }

    console.log(
      "[AirSpan] H.264 encoder stopped.",
    );
  };
}
