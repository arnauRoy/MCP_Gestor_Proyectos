import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  exactlyOneOf,
  expectedVersionField,
  nullable,
  pickIdentifier,
} from '../../../../src/mcp/schemas/shared.schema.js';
import { ValidationError } from '../../../../src/domain/errors.js';

describe('shared.schema',()=>{
    describe("nullable",()=>{
        const schema = nullable(z.string());
        it('acepta valores del schema original',()=>{
            const res = schema.safeParse('Hola');
            expect(res.success).toBe(true);
        }),

        it('no acepta valores diferentes al del schema',()=>{
            const res =schema.safeParse(1);
            expect(res.success).toBe(false);
        }),
        it('acepta valores nulos',()=>{
            const res =schema.safeParse(null);

            expect(res.success).toBe(true);
        })
    });

    describe("expectedVersionField",()=>{
        const schema=expectedVersionField('get_project');
        it('Acepta numeros positivos',()=>{
            const res = schema.safeParse(2);

            expect(res.success).toBe(true);
        });

        it('No acepta numeros negativos',()=>{
            const res = schema.safeParse(-1);

            expect(res.success).toBe(false);
        });

        it('Rechaza cero',()=>{
            const res=schema.safeParse(0);

            expect(res.success).toBe(false);
        });

        it('Rechaza valorores diferentes de numeros positivos',()=>{
            const text=schema.safeParse("hola");
            const bool=schema.safeParse(true);
            const undefinedSchema=schema.safeParse(undefined);
            const nullSchema=schema.safeParse(null);

            expect(text.success).toBe(false);
            expect(bool.success).toBe(false);
            expect(undefinedSchema.success).toBe(false);
            expect(nullSchema.success).toBe(false);

        });
    })

    describe("exactlyOneOf",()=>{
        const validator = exactlyOneOf('projectId', 'projectKey');
        it("No acepta dos claves como valores una ha de ser undefined",()=>{

           const res = validator({projectId:"14129412",projectKey:"MCP"})
           
           expect(res).toBe(false);
            
        })

        it("No acepta los dos valores vacios",()=>{
            const res=validator({});

            expect(res).toBe(false);
        })

        it("Acepta cuando uno de los dos valores esta definido y el otro no",()=>{
            const resId = validator({projectId:"134241412"});
            const resKey=validator({projectKey:"MCP"});

            expect(resId).toBe(true);
            expect(resKey).toBe(true);
        })
    })

    describe("pickIdentifier",()=>{
        const identificador="1124124";
        const key="MCP";


        it("Acepta dos valores como campos devuelve el primero",()=>{
            const res=pickIdentifier(identificador,key,"Falta un identificador");

            expect(res===identificador).toBe(true);
        })

        it("Acepta un valor como campo y lo devuelve",()=>{
            const resId=pickIdentifier(identificador,undefined,"Falta un identificador");
            const resKey=pickIdentifier(undefined,key,"Falta un identificador");

            expect(resId===identificador).toBe(true);
            expect(resKey===key).toBe(true);
        })

        it('Lanza ValidationError cuando ambos son undefined', () => {
            
            expect(()=>
                pickIdentifier(undefined,undefined,"Falta un identificador")
                ).toThrow(ValidationError);
        })
    })
})