import { Pipe, PipeTransform } from '@angular/core';

/**
 * After `translate`, for a text the server also stores: the translation, or the stored text when
 * there is none, which ngx-translate tells by returning the key.
 */
@Pipe({ name: 'orStored' })
export class OrStored implements PipeTransform {
  transform(translated: string, key: string, stored: string): string {
    return translated === key ? stored : translated;
  }
}
