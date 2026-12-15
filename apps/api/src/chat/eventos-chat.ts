import { Injectable } from '@nestjs/common';
import type { EventoChat } from '@carga24/shared';
import { Subject, type Observable } from 'rxjs';

/**
 * Avisos en vivo del chat (mensaje nuevo, leída, resuelta). Vive en memoria, como la cola:
 * alcanza mientras haya un solo servidor de API.
 */
@Injectable()
export class EventosChat {
  private readonly canal = new Subject<EventoChat>();

  emitir(evento: EventoChat): void {
    this.canal.next(evento);
  }

  flujo(): Observable<EventoChat> {
    return this.canal.asObservable();
  }
}
