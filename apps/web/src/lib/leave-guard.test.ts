import { expect, it, vi } from 'vitest'
import { leavePage, setLeaveGuard } from './leave-guard'

it('tanpa penjaga langsung jalan, dengan penjaga ditahan sampai disetujui', () => {
  const go = vi.fn()
  leavePage(go)
  expect(go).toHaveBeenCalledTimes(1)

  const held: (() => void)[] = []
  const release = setLeaveGuard((g) => held.push(g))
  leavePage(go)
  expect(go).toHaveBeenCalledTimes(1)
  held[0]?.()
  expect(go).toHaveBeenCalledTimes(2)

  release()
  leavePage(go)
  expect(go).toHaveBeenCalledTimes(3)
})

it('pelepas penjaga lama tidak mencabut penjaga yang baru', () => {
  const go = vi.fn()
  const releaseOld = setLeaveGuard(() => {})
  const release = setLeaveGuard(() => {})
  releaseOld()
  leavePage(go)
  expect(go).not.toHaveBeenCalled()
  release()
})
