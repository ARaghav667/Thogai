import { vi, describe, it, expect } from 'vitest'

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {
    workerSrc: ''
  },
  version: '1.0.0'
}))

import App from './App'

describe('App smoke test', () => {
  it('App component exports a function', () => {
    expect(typeof App).toBe('function')
  })
})
