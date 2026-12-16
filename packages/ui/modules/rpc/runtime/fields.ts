import type { Message } from '@bufbuild/protobuf'

type FieldValue<T> = T extends Message ? MessageFields<T> : T extends (infer Item)[] ? FieldValue<Item>[] : T

/** Plain record fields from a generated message, preserving optionality and repeated message fields. */
export type MessageFields<T extends Message> = {
  [Key in keyof T as Key extends keyof Message ? never : Key]: FieldValue<T[Key]>
}
