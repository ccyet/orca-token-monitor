import { assert, describe, test } from 'orca/testing'
import { fmtTokens } from './format.ts'

describe('Token formatting', () => {
  test('a value that rounds up to the next unit is shown in that unit', () => {
    assert.deepEqual(
      [999, 99_900, 999_499, 999_500, 999_900, 1_000_000, 999_949_999, 999_950_000].map(fmtTokens),
      ['999', '99.9k', '999k', '1.00M', '1.00M', '1.00M', '999.9M', '1.00B']
    )
  })
})
