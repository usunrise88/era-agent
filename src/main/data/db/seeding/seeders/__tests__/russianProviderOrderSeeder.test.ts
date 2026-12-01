import { setupTestDatabase } from '@test-helpers/db'
import { asc } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { userProviderTable } from '@data/db/schemas/userProvider'

import { RussianProviderOrderSeeder } from '../russianProviderOrderSeeder'

describe('RussianProviderOrderSeeder', () => {
  const dbh = setupTestDatabase()

  const insert = (...ids: string[]) =>
    dbh.db
      .insert(userProviderTable)
      .values(ids.map((id, index) => ({ providerId: id, name: id, orderKey: `a${index}` })))
      .run()
  const order = () =>
    dbh.db
      .select({ id: userProviderTable.providerId })
      .from(userProviderTable)
      .orderBy(asc(userProviderTable.orderKey))
      .all()
      .map((row) => row.id)

  it('moves the providers an upgrade appended to right after Dialogist', () => {
    insert('dialogist', 'silicon', 'openai', 'justai', 'neuraldeep', 'cloudru', 'mws', 'yandex')

    new RussianProviderOrderSeeder().run(dbh.db)

    expect(order()).toEqual(['dialogist', 'yandex', 'mws', 'cloudru', 'neuraldeep', 'justai', 'silicon', 'openai'])
  })

  it('puts them on top when there is no Dialogist row, and leaves the rest in place', () => {
    insert('silicon', 'openai', 'yandex')

    new RussianProviderOrderSeeder().run(dbh.db)

    expect(order()).toEqual(['yandex', 'silicon', 'openai'])
  })
})
