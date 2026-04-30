import express, { type Request, type Response, type NextFunction } from 'express'
import {
  findPendingSignalsForExecution,
  findSignalById,
  markSignalExecuted,
  markSignalFailed,
  markSignalClosed,
} from '../db/repositories/signals.js'
import { recordOutcome } from '../db/repositories/outcomes.js'
import {
  insertOpenChatLog,
  type OpenChatCategory,
} from '../db/repositories/open-chat.js'
import { classifyOpenChatMessage } from '../openchat/classifier.js'
import { processOpenChatEntry } from '../openchat/processor.js'
import { processOpenChatResult } from '../openchat/result-processor.js'
import { config } from '../config.js'
import { log } from '../logger.js'

interface AckBody {
  ticket?: number
  executedPrice?: number
  failed?: boolean
}

interface OpenChatIngestBody {
  sourceMessageId?: string
  sourceChat?: string
  senderName?: string
  postedAt?: string
  message?: string
  // 明示的に category を指定すると分類器の結果を上書き
  forceCategory?: OpenChatCategory
}

interface OutcomeBody {
  signalId?: number
  hitTp?: boolean
  hitSl?: boolean
  pnlPips?: number
  closedAt?: string
  notes?: string
}

function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const expected = config.api.token
  const provided = req.header('x-api-key')
  if (provided !== expected) {
    res.status(401).json({ success: false, error: 'unauthorized' })
    return
  }
  next()
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function startApiServer(): void {
  if (!config.api.enabled) {
    log.info('API server: 無効（API_ENABLED=false）')
    return
  }

  const app = express()
  app.use(express.json({ limit: '64kb' }))

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok' } })
  })

  app.use('/api', authMiddleware)

  // GET /api/signals/pending  — EAがポーリング
  app.get('/api/signals/pending', async (_req, res) => {
    try {
      const pending = await findPendingSignalsForExecution(10)
      res.json({ success: true, data: pending })
    } catch (err) {
      log.error('GET /api/signals/pending エラー', err)
      res.status(500).json({ success: false, error: 'internal_error' })
    }
  })

  // POST /api/signals/:id/ack — EAが発注成功/失敗を通知
  app.post('/api/signals/:id/ack', async (req, res) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ success: false, error: 'invalid_id' })
      return
    }

    const body = req.body as AckBody

    try {
      const signal = await findSignalById(id)
      if (!signal) {
        res.status(404).json({ success: false, error: 'not_found' })
        return
      }

      if (body.failed === true) {
        await markSignalFailed(id)
        log.info(`signal ${id} を FAILED に更新`)
        res.json({ success: true, data: { id, status: 'FAILED' } })
        return
      }

      if (!isFiniteNumber(body.ticket) || !isFiniteNumber(body.executedPrice)) {
        res.status(400).json({ success: false, error: 'ticket_or_executedPrice_missing' })
        return
      }

      await markSignalExecuted(id, body.ticket, body.executedPrice)
      log.info(`signal ${id} を EXECUTED に更新 (ticket=${body.ticket}, price=${body.executedPrice})`)
      res.json({ success: true, data: { id, status: 'EXECUTED' } })
    } catch (err) {
      log.error(`POST /api/signals/${id}/ack エラー`, err)
      res.status(500).json({ success: false, error: 'internal_error' })
    }
  })

  // POST /api/openchat/ingest — Mac側ヘルパーがOpenChatメッセージを投入
  app.post('/api/openchat/ingest', async (req, res) => {
    const body = req.body as OpenChatIngestBody

    if (!body.message || body.message.length === 0) {
      res.status(400).json({ success: false, error: 'message_required' })
      return
    }
    if (!body.sourceMessageId) {
      res.status(400).json({ success: false, error: 'sourceMessageId_required' })
      return
    }

    try {
      const classified = classifyOpenChatMessage(body.message)
      const category = body.forceCategory ?? classified.category

      const insertResult = await insertOpenChatLog({
        sourceMessageId: body.sourceMessageId,
        sourceChat: body.sourceChat,
        senderName: body.senderName,
        postedAt: body.postedAt,
        category,
        rawText: body.message,
        parsedJson: JSON.stringify(classified.parsed),
      })

      log.info(
        `OpenChat受信: ${insertResult.isNew ? '新規' : '既存'} category=${category} sender=${body.senderName ?? '-'}`,
      )

      let signalResult: { signalId: number; decision?: string } | null = null

      if (category === 'ENTRY' && insertResult.isNew) {
        signalResult = await processOpenChatEntry(classified.parsed, {
          sourceMessageId: body.sourceMessageId,
          senderName: body.senderName,
          sourceChat: body.sourceChat,
        }).catch((err) => {
          log.error('OpenChat signal pipeline エラー', err)
          return null
        })
      }

      if (category === 'RESULT' && insertResult.isNew) {
        signalResult = await processOpenChatResult(classified.parsed, {
          sourceMessageId: body.sourceMessageId,
          senderName: body.senderName,
        }).catch((err) => {
          log.error('OpenChat result pipeline エラー', err)
          return null
        })
      }

      res.json({
        success: true,
        data: {
          id: insertResult.id,
          isNew: insertResult.isNew,
          category,
          parsed: classified.parsed,
          ...(signalResult ? { signalId: signalResult.signalId, ...(signalResult.decision ? { decision: signalResult.decision } : {}) } : {}),
        },
      })
    } catch (err) {
      log.error('POST /api/openchat/ingest エラー', err)
      res.status(500).json({ success: false, error: 'internal_error' })
    }
  })

  // POST /api/outcomes — EAがクローズを通知
  app.post('/api/outcomes', async (req, res) => {
    const body = req.body as OutcomeBody

    if (!isFiniteNumber(body.signalId)) {
      res.status(400).json({ success: false, error: 'signalId_required' })
      return
    }

    try {
      const signal = await findSignalById(body.signalId)
      if (!signal) {
        res.status(404).json({ success: false, error: 'not_found' })
        return
      }

      await recordOutcome({
        signalId: body.signalId,
        hitTp: body.hitTp ?? null,
        hitSl: body.hitSl ?? null,
        closedAt: body.closedAt ?? new Date().toISOString(),
        pnlPips: isFiniteNumber(body.pnlPips) ? body.pnlPips : undefined,
        notes: body.notes,
      })
      await markSignalClosed(body.signalId)
      log.info(`signal ${body.signalId} を CLOSED に更新 (pnl=${body.pnlPips ?? 'n/a'})`)
      res.json({ success: true, data: { id: body.signalId, status: 'CLOSED' } })
    } catch (err) {
      log.error('POST /api/outcomes エラー', err)
      res.status(500).json({ success: false, error: 'internal_error' })
    }
  })

  const port = config.api.port
  const host = config.api.host
  app.listen(port, host, () => {
    log.success(`API server listening on http://${host}:${port}`)
  })
}
